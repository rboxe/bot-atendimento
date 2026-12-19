import { askClaude } from "../brain/claude";
import { prefilter } from "../brain/prefilter";
import { buildRequest } from "../brain/prompt";
import { findUnknownValues, formatWarnings } from "../brain/values";
import { COPY } from "../copy";
import type { Deps } from "../deps";
import { scheduleFollowup } from "../followup/followup";
import { summaryFor } from "../handoff/alert-text";
import { escalate } from "../handoff/handoff";
import { setOptOut, upsertContact } from "../store/contacts";
import { bumpBotReplies, currentConversation, markDisclosed, updateAfterReply } from "../store/conversations";
import { activePause } from "../store/handoffs";
import { insertMessage, recentMessages } from "../store/messages";
import { cancelTasks } from "../store/tasks";
import type { Conversation, InboundMessage, Stage } from "../types";

export type TurnOutcome = "replied" | "escalated" | "paused" | "optout" | "ignored" | "limit" | "off" | "media";

const CLAUDE_TIMEOUT_MS = 8_000;
const MIN_CONFIDENCE = 0.6;
/** Intervalo entre a apresentação e a primeira resposta, para chegarem em ordem. */
const GREETING_GAP_MS = 2_000;
const HISTORY_SIZE = 12;
const STAGES: readonly Stage[] = ["novo", "interessado", "link_enviado", "aluno"];

interface TurnReport {
  intent?: string;
  reason?: string;
  inputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  /** Valores barrados pelo validador (primeira tentativa). */
  blockedValues?: string[];
  /** Avisos de formatação (não barram o envio). */
  warnings?: string[];
}

/** Um turno do bot para as mensagens juntadas de um contato. Registra uma linha de log JSON. */
export async function handleTurn(deps: Deps, waId: string, msgs: InboundMessage[]): Promise<TurnOutcome> {
  const started = Date.now();
  const report: TurnReport = {};
  let outcome: TurnOutcome | "error" = "error";
  try {
    outcome = await runTurn(deps, waId, msgs, report);
    return outcome;
  } finally {
    console.log(
      JSON.stringify({ event: "turn", contact: await contactHash(waId), outcome, ...report, latencyMs: Date.now() - started }),
    );
  }
}

async function runTurn(deps: Deps, waId: string, msgs: InboundMessage[], report: TurnReport): Promise<TurnOutcome> {
  const now = deps.now();
  await upsertContact(deps.db, waId, now);
  const conversation = await currentConversation(deps.db, waId, now);
  const history = await recentMessages(deps.db, conversation.id, HISTORY_SIZE);

  // Grava as mensagens do turno; as já gravadas (webhook repetido) não contam.
  const fresh: InboundMessage[] = [];
  for (const m of msgs) {
    const inserted = await insertMessage(deps.db, {
      conversationId: conversation.id,
      direction: "in",
      type: m.type,
      text: m.text ?? null,
      wamid: m.wamid,
      createdAt: m.at,
    });
    if (inserted) fresh.push(m);
  }
  if (fresh.length === 0) return "ignored";

  // BOT_MODE=off: só grava o que chegou. Nada de IA, resposta ou aviso.
  if (deps.config.botMode === "off") return "off";

  if (await activePause(deps.db, waId, now)) return "paused";

  // O lead respondeu: o follow-up pendente perde o sentido.
  await cancelTasks(deps.db, waId, "followup");

  const results = fresh.map(prefilter);
  if (results.some((r) => r.action === "optout")) {
    await setOptOut(deps.db, waId, true);
    await sendAndRecord(deps, waId, conversation.id, COPY.optout, { optout: true });
    return "optout";
  }
  const escalation = results.find((r) => r.action === "escalate");
  if (escalation && escalation.action === "escalate") {
    report.reason = escalation.reason;
    await greetIfFirst(deps, waId, conversation);
    const leadMessage = escalation.reason === "pedido_humano" ? COPY.escalateRequested : undefined;
    await escalate(deps, waId, conversation.id, escalation.reason, leadMessage, summaryFor(escalation.reason, leadText(fresh)));
    return "escalated";
  }
  const texts = results.flatMap((r) => (r.action === "pass" ? [r.text] : []));
  if (texts.length === 0) {
    // Áudio, foto, vídeo ou documento sem texto: pedir para escrever (base de 03/12).
    if (results.some((r) => r.action === "media")) {
      await greetIfFirst(deps, waId, conversation);
      await sendAndRecord(deps, waId, conversation.id, COPY.mediaRetry, { mediaRetry: true });
      return "media";
    }
    return "ignored";
  }

  const today = localDay(now, deps.config.timezone);
  if (conversation.repliesDay === today && conversation.botRepliesToday >= deps.config.maxBotRepliesPerDay) {
    report.reason = "limite_diario";
    await greetIfFirst(deps, waId, conversation);
    await escalate(deps, waId, conversation.id, "limite_diario", COPY.escalateRequested, summaryFor("limite_diario", texts.join(" ")));
    return "limit";
  }

  const turnText = texts.join("\n");
  const requestFor = (correction?: string) =>
    buildRequest({ baseMd: deps.baseMd, history, turnText, stage: conversation.stage, now, tz: deps.config.timezone, correction });

  let answer = await askClaude(deps.claude, requestFor(), CLAUDE_TIMEOUT_MS);
  if (!answer.ok) {
    report.reason = `ia_${answer.reason}`;
    await greetIfFirst(deps, waId, conversation);
    await escalate(deps, waId, conversation.id, report.reason, COPY.aiError, summaryFor(report.reason, turnText));
    return "escalated";
  }

  // Validador: valores (R$, %, horários) precisam existir na base ou na mensagem do lead.
  let unknown = findUnknownValues(answer.reply.reply, deps.baseMd, turnText);
  if (unknown.length > 0) {
    report.blockedValues = unknown;
    const retry = await askClaude(
      deps.claude,
      requestFor(
        `na resposta anterior você citou ${unknown.join(", ")}, que não está na base de conhecimento. Responda de novo usando só valores, horários e porcentagens que estejam na base.`,
      ),
      CLAUDE_TIMEOUT_MS,
    );
    unknown = retry.ok ? findUnknownValues(retry.reply.reply, deps.baseMd, turnText) : ["(sem resposta)"];
    if (!retry.ok || unknown.length > 0) {
      report.reason = "valor_fora_da_base";
      await greetIfFirst(deps, waId, conversation);
      const escalated = await escalate(deps, waId, conversation.id, report.reason, COPY.priceCheckEscalate, summaryFor(report.reason, turnText));
      if (!escalated) await sendAndRecord(deps, waId, conversation.id, COPY.priceCheck, { priceCheck: true });
      return "escalated";
    }
    answer = retry;
  }

  const brain = answer.reply;
  report.intent = brain.intent;
  report.inputTokens = answer.usage.input_tokens;
  report.outputTokens = answer.usage.output_tokens;
  report.cacheReadTokens = answer.usage.cache_read_input_tokens ?? 0;
  const stage: Stage = STAGES.includes(brain.stage as Stage) ? (brain.stage as Stage) : conversation.stage;
  if (brain.escalate) {
    // A resposta da IA segue o que a base pede para o caso (ex.: perguntar qual é a lesão).
    report.reason = `ia: ${brain.escalate_reason || "pediu professor"}`;
    if (await activePause(deps.db, waId, deps.now())) return "paused";
    await greetIfFirst(deps, waId, conversation);
    const escalated = await escalate(deps, waId, conversation.id, report.reason, brain.reply, summaryFor(report.reason, turnText));
    if (!escalated) await sendAndRecord(deps, waId, conversation.id, brain.reply, { escalation: report.reason, alreadyOpen: true });
    return "escalated";
  }
  if (brain.confidence < MIN_CONFIDENCE) {
    report.reason = "confianca_baixa";
    await greetIfFirst(deps, waId, conversation);
    await escalate(deps, waId, conversation.id, report.reason, undefined, summaryFor(report.reason, turnText));
    return "escalated";
  }
  const warnings = formatWarnings(brain.reply);
  if (warnings.length > 0) report.warnings = warnings;

  // O professor pode ter assumido enquanto a IA respondia.
  if (await activePause(deps.db, waId, deps.now())) return "paused";

  await greetIfFirst(deps, waId, conversation);
  await sendAndRecord(deps, waId, conversation.id, brain.reply, {
    intent: brain.intent,
    stage,
    confidence: brain.confidence,
    inputTokens: answer.usage.input_tokens,
    outputTokens: answer.usage.output_tokens,
    cacheReadTokens: answer.usage.cache_read_input_tokens ?? 0,
  });
  await updateAfterReply(deps.db, conversation.id, { stage, lastIntent: brain.intent, aiDisclosed: true });
  await bumpBotReplies(deps.db, conversation.id, today);
  if (stage !== "aluno") await scheduleFollowup(deps, waId, deps.now());
  return "replied";
}

/** Primeira mensagem do bot na conversa: manda a apresentação sozinha e espera um pouco antes da resposta. */
async function greetIfFirst(deps: Deps, waId: string, conversation: Conversation): Promise<void> {
  if (conversation.aiDisclosed) return;
  await sendAndRecord(deps, waId, conversation.id, COPY.disclosure(privacyUrl(deps.baseMd)), { disclosure: true });
  await markDisclosed(deps.db, conversation.id);
  conversation.aiDisclosed = true;
  await deps.sleep(GREETING_GAP_MS);
}

async function sendAndRecord(deps: Deps, waId: string, conversationId: number, text: string, meta: Record<string, unknown>): Promise<void> {
  const result = await deps.outbox.sendText(waId, text);
  await insertMessage(deps.db, {
    conversationId,
    direction: "bot",
    type: "text",
    text,
    wamid: result.wamid,
    createdAt: deps.now(),
    meta: result.sent ? meta : { ...meta, shadow: true },
  });
}

/** Identificador do contato para logs: 12 caracteres do SHA-256, sem o telefone. */
async function contactHash(waId: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(waId));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 12);
}

/** Texto das mensagens do turno, para o resumo do aviso ao professor. */
function leadText(msgs: InboundMessage[]): string {
  return msgs.map((m) => m.text ?? "").filter(Boolean).join(" ");
}

function localDay(date: Date, timezone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

function privacyUrl(baseMd: string): string | undefined {
  return baseMd.match(/https?:\/\/\S*privacidade\S*/i)?.[0];
}

import { COPY } from "../copy";
import type { Deps } from "../deps";
import { currentConversation, setStage } from "../store/conversations";
import { getHandoff, hasOpenHandoff, markAlerted, openHandoff, renewPause, resolveHandoffs, resolveHandoffsOlderThan } from "../store/handoffs";
import { alertContact, templateParam } from "./alert-text";
import { insertMessage } from "../store/messages";
import { cancelTasks, finishTask, scheduleTask } from "../store/tasks";
import type { Task } from "../types";

const MIN_MS = 60_000;
const HOUR_MS = 60 * MIN_MS;

/**
 * Passa a conversa para o professor: avisa o lead e agenda o aviso aos professores. Não pausa o bot.
 * Se já há escalação aberta para o contato, não repete a mensagem nem o aviso. Devolve se escalou agora.
 */
export async function escalate(
  deps: Deps,
  waId: string,
  conversationId: number,
  reason: string,
  leadMessage?: string,
  summary?: string,
): Promise<boolean> {
  if (await hasOpenHandoff(deps.db, waId)) return false;

  const now = deps.now();
  const text = leadMessage ?? COPY.escalate;
  const result = await deps.outbox.sendText(waId, text);
  await insertMessage(deps.db, {
    conversationId,
    direction: "bot",
    type: "text",
    text,
    wamid: result.wamid,
    createdAt: now,
    meta: { escalation: reason, ...(result.sent ? {} : { shadow: true }) },
  });

  const handoffId = await openHandoff(deps.db, conversationId, waId, reason, now, summary ?? templateParam(reason));
  await setStage(deps.db, conversationId, "humano");
  await cancelTasks(deps.db, waId, "followup");
  await scheduleTask(deps.db, { kind: "alert", waId, dueAt: now, payload: { handoffId } }, now);
  return true;
}

/** Professor respondeu pelo app: grava, renova a pausa e encerra os avisos pendentes. */
export async function onEcho(deps: Deps, waId: string, wamid: string, text: string | undefined, at: Date): Promise<void> {
  const conversation = await currentConversation(deps.db, waId, at);
  await insertMessage(deps.db, { conversationId: conversation.id, direction: "human", type: "text", text: text ?? null, wamid, createdAt: at });
  await renewPause(deps.db, waId, new Date(at.getTime() + deps.config.humanPauseHours * HOUR_MS), at);
  await resolveHandoffs(deps.db, waId, at);
  for (const kind of ["alert", "realert", "followup"] as const) await cancelTasks(deps.db, waId, kind);
}

/**
 * Executa tarefas de aviso vencidas: um template por escalação para cada professor, com o contato (e link
 * wa.me) e o resumo do assunto. O professor chama o lead pelo número dele. Escalação já resolvida é pulada.
 * Não há reaviso; tarefas "realert" antigas são encerradas sem envio.
 */
export async function runAlerts(deps: Deps, tasks: Task[]): Promise<void> {
  const now = deps.now();
  for (const task of tasks.filter((t) => t.kind === "alert" || t.kind === "realert")) {
    if (task.kind === "realert") {
      await finishTask(deps.db, task.id, "skipped");
      continue;
    }
    const handoff = await getHandoff(deps.db, Number(task.payload.handoffId));
    if (!handoff || !handoff.open) {
      await finishTask(deps.db, task.id, "skipped");
      continue;
    }
    if (deps.config.professorNumbers.length === 0) {
      console.warn("PROFESSOR_NUMBERS vazio: aviso não enviado");
      await finishTask(deps.db, task.id, "skipped");
      continue;
    }

    const params = [alertContact(handoff.waId), templateParam(handoff.summary ?? handoff.reason)];
    for (const professor of deps.config.professorNumbers) {
      await deps.outbox.sendTemplate(professor, deps.config.templateAlertName, params);
    }
    await markAlerted(deps.db, [handoff.id], now);
    await finishTask(deps.db, task.id, "done");
  }
}

/**
 * Fecha escalações abertas há mais de ESCALATION_CLOSE_HOURS. O professor atende pelo número dele, então o
 * eco não chega; sem isso o contato ficaria com escalação aberta para sempre e um novo assunto não avisaria.
 */
export async function closeStaleHandoffs(deps: Deps): Promise<number> {
  const now = deps.now();
  const cutoff = new Date(now.getTime() - deps.config.escalationCloseHours * HOUR_MS);
  return resolveHandoffsOlderThan(deps.db, cutoff, now);
}

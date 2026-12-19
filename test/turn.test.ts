import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { Message, MessageCreateParams } from "@anthropic-ai/sdk/resources/messages/messages";
import type { BrainReply, ClaudeLike } from "../src/brain/claude";
import { COPY } from "../src/copy";
import { handleTurn } from "../src/session/turn";
import { getContact } from "../src/store/contacts";
import { renewPause } from "../src/store/handoffs";
import type { InboundMessage, InboundType } from "../src/types";
import { clearDb, makeDeps } from "./helpers/deps";

const t0 = new Date("2026-11-23T15:00:00Z");
const GREETING = COPY.disclosure();
let seq = 0;
const msg = (waId: string, text?: string, type: InboundType = "text"): InboundMessage => ({
  waId,
  wamid: `wamid.turn${++seq}`,
  type,
  ...(text !== undefined ? { text } : {}),
  at: t0,
});

const reply = (overrides: Partial<BrainReply> = {}): BrainReply => ({
  reply: "O plano mensal custa R$ 999.",
  intent: "preco",
  stage: "interessado",
  escalate: false,
  escalate_reason: "",
  confidence: 0.9,
  ...overrides,
});

function claudeReturning(replies: BrainReply[], onCall?: (req: MessageCreateParams) => Promise<void>): { claude: ClaudeLike; requests: MessageCreateParams[] } {
  const requests: MessageCreateParams[] = [];
  return {
    requests,
    claude: {
      create: async (req) => {
        requests.push(req);
        await onCall?.(req);
        const next = replies.shift() ?? reply();
        return {
          id: "msg",
          type: "message",
          role: "assistant",
          model: "claude-haiku-5-5",
          content: [{ type: "text", text: JSON.stringify(next), citations: null }],
          stop_reason: "end_turn",
          stop_sequence: null,
          usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
        } as unknown as Message;
      },
    },
  };
}

beforeEach(clearDb);

describe("handleTurn", () => {
  it("na primeira vez manda a apresentação sozinha, espera 2 s e depois a resposta", async () => {
    const { claude } = claudeReturning([reply(), reply({ reply: "As aulas são de segunda a sábado.", intent: "horario" })]);
    const { deps, sent, sleeps } = makeDeps({ now: t0 }, { claude });
    expect(await handleTurn(deps, "5527911140001", [msg("5527911140001", "Quanto custa?")])).toBe("replied");
    expect(sent.map((s) => s.body)).toEqual([GREETING, "O plano mensal custa R$ 999."]);
    expect(sleeps).toEqual([2_000]);

    expect(await handleTurn(deps, "5527911140001", [msg("5527911140001", "E os horários?")])).toBe("replied");
    expect(sent.map((s) => s.body).slice(2)).toEqual(["As aulas são de segunda a sábado."]);
    expect(sleeps).toEqual([2_000]);
  });

  it("escalação na primeira mensagem também vem depois da apresentação", async () => {
    const { deps, sent } = makeDeps({ now: t0 }, { claude: claudeReturning([]).claude });
    expect(await handleTurn(deps, "5527911140040", [msg("5527911140040", "Quero cancelar meu plano")])).toBe("escalated");
    expect(sent.map((s) => s.body)).toEqual([GREETING, COPY.escalate]);
  });

  it("opt-out na primeira mensagem não manda apresentação", async () => {
    const { deps, sent } = makeDeps({ now: t0 }, { claude: claudeReturning([]).claude });
    expect(await handleTurn(deps, "5527911140041", [msg("5527911140041", "sair")])).toBe("optout");
    expect(sent.map((s) => s.body)).toEqual([COPY.optout]);
  });

  it("valor fora da base gera nova tentativa e envia a resposta corrigida", async () => {
    const { claude, requests } = claudeReturning([reply({ reply: "Custa R$ 199,90." }), reply({ reply: "Custa R$ 999." })]);
    const { deps, sent } = makeDeps({ now: t0 }, { claude });
    expect(await handleTurn(deps, "5527911140020", [msg("5527911140020", "Quanto custa?")])).toBe("replied");
    expect(requests).toHaveLength(2);
    expect(JSON.stringify(requests[1]?.messages.at(-1))).toContain("R$ 199,90");
    expect(sent).toHaveLength(2);
    expect(sent[1]?.body).toContain("Custa R$ 999.");
    expect(sent[1]?.body).not.toContain("199,90");
  });

  it("valor fora da base duas vezes manda o link dos planos e chama o professor", async () => {
    const { claude } = claudeReturning([reply({ reply: "Custa R$ 199,90." }), reply({ reply: "Custa R$ 189,90." })]);
    const { deps, sent } = makeDeps({ now: t0 }, { claude });
    expect(await handleTurn(deps, "5527911140021", [msg("5527911140021", "Quanto custa?")])).toBe("escalated");
    expect(sent.map((s) => s.body)).toEqual([GREETING, COPY.priceCheckEscalate]);
    const handoff = await env.DB.prepare("SELECT reason FROM handoffs WHERE wa_id = ?").bind("5527911140021").first<{ reason: string }>();
    expect(handoff?.reason).toBe("valor_fora_da_base");
  });

  it("valor fora da base com escalação já aberta manda só o link dos planos", async () => {
    const { claude } = claudeReturning([reply({ reply: "Custa R$ 199,90." }), reply({ reply: "Custa R$ 189,90." })]);
    const { deps, sent } = makeDeps({ now: t0 }, { claude });
    await handleTurn(deps, "5527911140022", [msg("5527911140022", "Quero cancelar meu plano")]);
    expect(await handleTurn(deps, "5527911140022", [msg("5527911140022", "Quanto custa?")])).toBe("escalated");
    expect(sent.map((s) => s.body)).toEqual([GREETING, COPY.escalate, COPY.priceCheck]);
  });

  it("confiança baixa escala", async () => {
    const { claude } = claudeReturning([reply({ confidence: 0.5 })]);
    const { deps, sent } = makeDeps({ now: t0 }, { claude });
    expect(await handleTurn(deps, "5527911140002", [msg("5527911140002", "Vocês têm desconto?")])).toBe("escalated");
    expect(sent.map((s) => s.body)).toEqual([GREETING, COPY.escalate]);
  });

  it("pausa ativa não responde", async () => {
    const { claude, requests } = claudeReturning([]);
    const { deps, sent } = makeDeps({ now: t0 }, { claude });
    await renewPause(env.DB, "5527911140003", new Date(t0.getTime() + 60 * 60_000), t0);
    expect(await handleTurn(deps, "5527911140003", [msg("5527911140003", "oi?")])).toBe("paused");
    expect(sent).toEqual([]);
    expect(requests).toEqual([]);
  });

  it("eco do professor durante a chamada à IA impede o envio", async () => {
    const { claude } = claudeReturning([reply()], async () => {
      await renewPause(env.DB, "5527911140004", new Date(t0.getTime() + 12 * 60 * 60_000), t0);
    });
    const { deps, sent } = makeDeps({ now: t0 }, { claude });
    expect(await handleTurn(deps, "5527911140004", [msg("5527911140004", "Quanto custa?")])).toBe("paused");
    expect(sent).toEqual([]);
  });

  it("passado o limite diário, escala por limite", async () => {
    const intents = ["preco", "horario", "localizacao", "agendamento", "outro", "preco"];
    const { claude } = claudeReturning(intents.map((intent, i) => reply({ intent, stage: i % 2 ? "novo" : "interessado" })));
    const { deps, sent } = makeDeps({ now: t0 }, { claude, vars: { MAX_BOT_REPLIES_PER_DAY: "6" } });
    for (let i = 0; i < 6; i++) {
      expect(await handleTurn(deps, "5527911140005", [msg("5527911140005", `pergunta ${i}?`)])).toBe("replied");
    }
    expect(await handleTurn(deps, "5527911140005", [msg("5527911140005", "mais uma?")])).toBe("limit");
    expect(sent.at(-1)?.body).toBe(COPY.escalateRequested);
  });

  it("pedido para falar com professor usa a mensagem sem 'não tenho domínio'", async () => {
    const { deps, sent } = makeDeps({ now: t0 }, { claude: claudeReturning([]).claude });
    expect(await handleTurn(deps, "5527911140030", [msg("5527911140030", "Quero falar com um humano")])).toBe("escalated");
    expect(sent.map((s) => s.body)).toEqual([GREETING, COPY.escalateRequested]);
  });

  it("em shadow grava a resposta marcada e não envia nada", async () => {
    const { claude } = claudeReturning([reply()]);
    const { deps } = makeDeps({ now: t0 }, { claude, sent: false, vars: { BOT_MODE: "shadow" } });
    expect(await handleTurn(deps, "5527911140006", [msg("5527911140006", "Quanto custa?")])).toBe("replied");
    const row = await env.DB.prepare("SELECT meta FROM messages WHERE direction = 'bot'").first<{ meta: string }>();
    expect(JSON.parse(row!.meta).shadow).toBe(true);
  });

  it("em off grava a mensagem recebida e não chama o Claude", async () => {
    const { claude, requests } = claudeReturning([reply()]);
    const { deps, sent } = makeDeps({ now: t0 }, { claude, vars: { BOT_MODE: "off" } });
    expect(await handleTurn(deps, "5527911140015", [msg("5527911140015", "Quanto custa?")])).toBe("off");
    expect(requests).toEqual([]);
    expect(sent).toEqual([]);
    const rows = await env.DB.prepare("SELECT direction FROM messages").all<{ direction: string }>();
    expect(rows.results.map((r) => r.direction)).toEqual(["in"]);
  });

  it("não envia o telefone do contato ao Claude", async () => {
    const { claude, requests } = claudeReturning([reply()]);
    const { deps } = makeDeps({ now: t0 }, { claude });
    await handleTurn(deps, "5527911140007", [msg("5527911140007", "Quanto custa?")]);
    expect(JSON.stringify(requests[0])).not.toContain("5527911140007");
  });

  it("escalação do pré-filtro guarda resumo com o trecho da mensagem do lead", async () => {
    const { deps } = makeDeps({ now: t0 }, { claude: claudeReturning([]).claude });
    await handleTurn(deps, "5527911140024", [msg("5527911140024", "Quero cancelar meu plano")]);
    const handoff = await env.DB.prepare("SELECT summary FROM handoffs WHERE wa_id = ?").bind("5527911140024").first<{ summary: string }>();
    expect(handoff?.summary).toBe('Pedido de cancelamento: "Quero cancelar meu plano"');
  });

  it("PARAR faz opt-out", async () => {
    const { claude, requests } = claudeReturning([]);
    const { deps, sent } = makeDeps({ now: t0 }, { claude });
    expect(await handleTurn(deps, "5527911140008", [msg("5527911140008", "PARAR")])).toBe("optout");
    expect(sent.map((s) => s.body)).toEqual([COPY.optout]);
    expect((await getContact(env.DB, "5527911140008"))?.optedOut).toBe(true);
    expect(requests).toEqual([]);
  });

  it("mesma intenção duas vezes seguidas continua respondendo", async () => {
    const { claude } = claudeReturning([reply(), reply()]);
    const { deps } = makeDeps({ now: t0 }, { claude });
    expect(await handleTurn(deps, "5527911140009", [msg("5527911140009", "Quanto custa?")])).toBe("replied");
    expect(await handleTurn(deps, "5527911140009", [msg("5527911140009", "Mas quanto custa mesmo?")])).toBe("replied");
  });

  it("depois de escalar, continua respondendo outras dúvidas", async () => {
    const { claude } = claudeReturning([reply({ intent: "horario", reply: "Temos aulas à noite, de segunda a sexta." })]);
    const { deps, sent } = makeDeps({ now: t0 }, { claude });
    expect(await handleTurn(deps, "5527911140016", [msg("5527911140016", "Quero cancelar meu plano")])).toBe("escalated");
    expect(await handleTurn(deps, "5527911140016", [msg("5527911140016", "E qual o horário da noite?")])).toBe("replied");
    expect(sent.map((s) => s.body)).toEqual([GREETING, COPY.escalate, expect.stringContaining("Temos aulas à noite, de segunda a sexta.")]);
  });

  it("insistir no tema já escalado não repete a mensagem de escalonamento", async () => {
    const { deps, sent } = makeDeps({ now: t0 }, { claude: claudeReturning([]).claude });
    await handleTurn(deps, "5527911140017", [msg("5527911140017", "Quero cancelar meu plano")]);
    await handleTurn(deps, "5527911140017", [msg("5527911140017", "E aí, como faço para cancelar?")]);
    expect(sent.map((s) => s.body)).toEqual([GREETING, COPY.escalate]);
  });

  it("áudio pede para escrever em texto, sem escalar", async () => {
    const { claude, requests } = claudeReturning([]);
    const { deps, sent } = makeDeps({ now: t0 }, { claude });
    expect(await handleTurn(deps, "5527911140010", [msg("5527911140010", undefined, "audio")])).toBe("media");
    expect(sent.map((s) => s.body)).toEqual([GREETING, COPY.mediaRetry]);
    expect(requests).toEqual([]);
    const handoffs = await env.DB.prepare("SELECT COUNT(*) AS n FROM handoffs WHERE wa_id = ?").bind("5527911140010").first<{ n: number }>();
    expect(handoffs?.n).toBe(0);
  });

  it("quando a IA escala, envia a própria resposta dela e abre a escalação", async () => {
    const pergunta = "Entendi! Qual é a lesão? Vou passar para a nossa equipe, que te responde por aqui.";
    const { claude } = claudeReturning([reply({ reply: pergunta, escalate: true, escalate_reason: "lesão" })]);
    const { deps, sent } = makeDeps({ now: t0 }, { claude });
    expect(await handleTurn(deps, "5527911140023", [msg("5527911140023", "Tenho uma lesão no joelho, posso treinar?")])).toBe("escalated");
    expect(sent[1]?.body).toContain(pergunta);
    const handoff = await env.DB.prepare("SELECT reason, summary FROM handoffs WHERE wa_id = ?").bind("5527911140023").first<{ reason: string; summary: string }>();
    expect(handoff?.reason).toContain("lesão");
    expect(handoff?.summary).toBe("lesão");
  });

  it("erro da IA escala com a mensagem de erro", async () => {
    const claude: ClaudeLike = { create: async () => { throw new Error("529 overloaded"); } };
    const { deps, sent } = makeDeps({ now: t0 }, { claude });
    expect(await handleTurn(deps, "5527911140011", [msg("5527911140011", "Quanto custa?")])).toBe("escalated");
    expect(sent.map((s) => s.body)).toEqual([GREETING, COPY.aiError]);
  });

  it("mensagem repetida (mesmo wamid) é ignorada", async () => {
    const { claude } = claudeReturning([reply()]);
    const { deps, sent } = makeDeps({ now: t0 }, { claude });
    const m = msg("5527911140012", "Quanto custa?");
    await handleTurn(deps, "5527911140012", [m]);
    expect(await handleTurn(deps, "5527911140012", [m])).toBe("ignored");
    expect(sent).toHaveLength(2);
  });

  it("agenda follow-up depois de responder", async () => {
    const { claude } = claudeReturning([reply()]);
    const { deps } = makeDeps({ now: t0 }, { claude });
    await handleTurn(deps, "5527911140013", [msg("5527911140013", "Quanto custa?")]);
    const task = await env.DB.prepare("SELECT kind FROM tasks WHERE wa_id = ? AND status = 'pending'").bind("5527911140013").first<{ kind: string }>();
    expect(task?.kind).toBe("followup");
  });
});

describe("log por turno", () => {
  it("registra um JSON por turno sem o telefone do contato", async () => {
    const { vi } = await import("vitest");
    const logs: string[] = [];
    const spy = vi.spyOn(console, "log").mockImplementation((line: unknown) => void logs.push(String(line)));
    try {
      const { claude } = claudeReturning([reply()]);
      const { deps } = makeDeps({ now: t0 }, { claude });
      await handleTurn(deps, "5527911140014", [msg("5527911140014", "Quanto custa?")]);
    } finally {
      spy.mockRestore();
    }
    const line = logs.map((l) => { try { return JSON.parse(l); } catch { return null; } }).find((l) => l?.event === "turn");
    expect(line).toMatchObject({ event: "turn", outcome: "replied", intent: "preco", inputTokens: 10, outputTokens: 5 });
    expect(line.contact).toHaveLength(12);
    expect(JSON.stringify(line)).not.toContain("5527911140014");
    expect(typeof line.latencyMs).toBe("number");
  });
});

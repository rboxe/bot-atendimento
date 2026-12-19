import { describe, expect, it } from "vitest";
import { buildRequest } from "../src/brain/prompt";
import { loadKnowledge } from "../src/brain/knowledge";
import type { StoredMessage } from "../src/types";

const base = loadKnowledge();
const now = new Date("2026-11-23T15:00:00Z");

function history(n: number): StoredMessage[] {
  return Array.from({ length: n }, (_, i) => ({
    id: i + 1,
    conversationId: 1,
    direction: i % 2 === 0 ? ("in" as const) : ("bot" as const),
    type: "text",
    text: `mensagem ${i}`,
    wamid: `wamid.${i}`,
    createdAt: new Date(now.getTime() - (n - i) * 60_000),
  }));
}

const input = (overrides: Partial<Parameters<typeof buildRequest>[0]> = {}) => ({
  baseMd: base,
  history: history(4),
  turnText: "Quanto custa?",
  stage: "interessado",
  now,
  tz: "America/Sao_Paulo",
  ...overrides,
});

describe("buildRequest", () => {
  it("usa Haiku 5.5 sem thinking e com 400 tokens de saída", () => {
    const req = buildRequest(input());
    expect(req.model).toBe("claude-haiku-5-5");
    expect(req.thinking).toEqual({ type: "disabled" });
    expect(req.max_tokens).toBe(400);
  });

  it("coloca cache de 1 hora no fim do system", () => {
    const req = buildRequest(input());
    const system = req.system as Array<{ cache_control?: unknown }>;
    expect(system.at(-1)?.cache_control).toEqual({ type: "ephemeral", ttl: "1h" });
  });

  it("system tem a base inteira e nada que muda por conversa", () => {
    const req = buildRequest(input({ stage: "etapa-sentinela" }));
    const systemText = JSON.stringify(req.system);
    expect(systemText).toContain("R$ 219,90");
    expect(systemText).not.toContain("etapa-sentinela");
  });

  it("system é idêntico com data e etapa diferentes", () => {
    const a = buildRequest(input());
    const b = buildRequest(input({ now: new Date("2026-12-01T09:00:00Z"), stage: "novo" }));
    expect(JSON.stringify(b.system)).toBe(JSON.stringify(a.system));
  });

  it("envia no máximo 12 mensagens de histórico mais o turno, terminando no turno do usuário", () => {
    const req = buildRequest(input({ history: history(30) }));
    expect(req.messages.length).toBeLessThanOrEqual(13);
    const last = req.messages.at(-1);
    expect(last?.role).toBe("user");
    expect(JSON.stringify(last?.content)).toContain("Quanto custa?");
    expect(req.messages[0]?.role).toBe("user");
  });

  it("pede saída em JSON com o esquema da spec", () => {
    const req = buildRequest(input());
    const format = req.output_config?.format;
    expect(format?.type).toBe("json_schema");
    const schema = format?.schema as { required: string[]; additionalProperties: boolean };
    expect(schema.required.sort()).toEqual(["confidence", "escalate", "escalate_reason", "intent", "reply", "stage"]);
    expect(schema.additionalProperties).toBe(false);
  });

  it("correção automática vai na última mensagem do usuário, sem mudar o system", () => {
    const plain = buildRequest(input());
    const corrected = buildRequest(input({ correction: "Os valores R$ 199,90 não estão na base." }));
    expect(JSON.stringify(corrected.system)).toBe(JSON.stringify(plain.system));
    const last = JSON.stringify(corrected.messages.at(-1)?.content);
    expect(last).toContain("Quanto custa?");
    expect(last).toContain("R$ 199,90");
  });
});

describe("regras de escalação no prompt", () => {
  it("pede para dizer que a assistente não domina o tema e que o lead pode continuar perguntando", () => {
    const req = buildRequest(input());
    const system = JSON.stringify(req.system);
    expect(system).toMatch(/não tem domínio sobre esse assunto/);
    expect(system).toMatch(/pode continuar perguntando/);
  });
});

describe("cumprimento", () => {
  it("pede para não cumprimentar, porque a apresentação vai à parte", () => {
    expect(JSON.stringify(buildRequest(input()).system)).toMatch(/Não comece a resposta com cumprimento/);
  });
});

describe("resumo para o professor", () => {
  it("escalate_reason é o pedido do lead, para o professor, sem citar base nem o bot", () => {
    const system = JSON.stringify(buildRequest(input()).system);
    expect(system).toMatch(/escalate_reason: resumo para o professor/);
    expect(system).toMatch(/Não mencione a base de conhecimento/);
  });
});

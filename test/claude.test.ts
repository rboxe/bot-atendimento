import { describe, expect, it } from "vitest";
import type { Message, MessageCreateParams } from "@anthropic-ai/sdk/resources/messages/messages";
import { askClaude, type ClaudeLike } from "../src/brain/claude";

const req = { model: "claude-haiku-5-5", max_tokens: 400, messages: [] } as unknown as MessageCreateParams;

const validReply = {
  reply: "O plano mensal custa R$ 999.",
  intent: "preco",
  stage: "interessado",
  escalate: false,
  escalate_reason: "",
  confidence: 0.9,
};

function message(text: string, stopReason: Message["stop_reason"] = "end_turn"): Message {
  return {
    id: "msg_1",
    type: "message",
    role: "assistant",
    model: "claude-haiku-5-5",
    content: [{ type: "text", text, citations: null }],
    stop_reason: stopReason,
    stop_sequence: null,
    usage: { input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 80, cache_creation_input_tokens: 0 },
  } as unknown as Message;
}

const client = (fn: ClaudeLike["create"]): ClaudeLike => ({ create: fn });

describe("askClaude", () => {
  it("devolve a resposta quando o JSON é válido", async () => {
    const result = await askClaude(client(async () => message(JSON.stringify(validReply))), req, 1000);
    expect(result).toMatchObject({ ok: true, reply: validReply });
  });

  it("trata recusa", async () => {
    const result = await askClaude(client(async () => message("", "refusal")), req, 1000);
    expect(result).toEqual({ ok: false, reason: "refusal" });
  });

  it("trata timeout", async () => {
    const slow = client(
      (_req, { signal }) =>
        new Promise((resolve, reject) => {
          const timer = setTimeout(() => resolve(message(JSON.stringify(validReply))), 200);
          signal.addEventListener("abort", () => {
            clearTimeout(timer);
            reject(new Error("aborted"));
          });
        }),
    );
    expect(await askClaude(slow, req, 50)).toEqual({ ok: false, reason: "timeout" });
  });

  it("trata erro da API", async () => {
    const failing = client(async () => {
      throw Object.assign(new Error("rate limited"), { status: 429 });
    });
    expect(await askClaude(failing, req, 1000)).toEqual({ ok: false, reason: "api_error" });
  });

  it("trata texto que não é JSON", async () => {
    expect(await askClaude(client(async () => message("olá")), req, 1000)).toEqual({ ok: false, reason: "invalid_json" });
  });

  it("trata JSON sem os campos esperados", async () => {
    const partial = JSON.stringify({ reply: "oi" });
    expect(await askClaude(client(async () => message(partial)), req, 1000)).toEqual({ ok: false, reason: "invalid_json" });
  });
});

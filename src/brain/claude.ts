import type { Message, MessageCreateParams, Usage } from "@anthropic-ai/sdk/resources/messages/messages";

export interface BrainReply {
  reply: string;
  intent: string;
  stage: string;
  escalate: boolean;
  escalate_reason: string;
  confidence: number;
}

/** O mínimo do cliente da Anthropic que o bot usa. Em produção: `anthropic.messages`. */
export interface ClaudeLike {
  create(req: MessageCreateParams, opts: { signal: AbortSignal }): Promise<Message>;
}

export type AskResult =
  | { ok: true; reply: BrainReply; usage: Usage }
  | { ok: false; reason: "refusal" | "timeout" | "api_error" | "invalid_json" };

/** Chama o Claude com prazo e normaliza o resultado. Nunca lança. */
export async function askClaude(client: ClaudeLike, req: MessageCreateParams, timeoutMs: number): Promise<AskResult> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  let message: Message;
  try {
    message = await client.create(req, { signal: controller.signal });
  } catch {
    return { ok: false, reason: timedOut ? "timeout" : "api_error" };
  } finally {
    clearTimeout(timer);
  }

  if (message.stop_reason === "refusal") return { ok: false, reason: "refusal" };

  const text = message.content.find((block) => block.type === "text")?.text ?? "";
  const reply = parseReply(text);
  if (!reply) return { ok: false, reason: "invalid_json" };
  return { ok: true, reply, usage: message.usage };
}

function parseReply(text: string): BrainReply | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  const valid =
    typeof v.reply === "string" &&
    v.reply.trim() !== "" &&
    typeof v.intent === "string" &&
    typeof v.stage === "string" &&
    typeof v.escalate === "boolean" &&
    typeof v.escalate_reason === "string" &&
    typeof v.confidence === "number";
  return valid ? (v as unknown as BrainReply) : null;
}

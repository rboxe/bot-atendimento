import { env } from "cloudflare:workers";
import type { MessageCreateParams } from "@anthropic-ai/sdk/resources/messages/messages";
import { loadConfig } from "../../src/config/config";
import type { ClaudeLike } from "../../src/brain/claude";
import type { Deps } from "../../src/deps";
import type { SendResult } from "../../src/whatsapp/outbox";

export interface Sent {
  kind: "text" | "template";
  to: string;
  body: string;
  params?: string[];
}

export const PROFESSORS = "+5527933330001,+5527933330002";

/** Deps com banco de teste, relógio controlado e WhatsApp/Claude falsos. */
export function makeDeps(clock: { now: Date }, options: { claude?: ClaudeLike; vars?: Partial<Record<keyof Env, string>>; sent?: boolean } = {}) {
  const sent: Sent[] = [];
  const requests: MessageCreateParams[] = [];
  const sleeps: number[] = [];
  const result = async (): Promise<SendResult> =>
    options.sent === false ? { wamid: `shadow-${sent.length}`, sent: false } : { wamid: `wamid.out${sent.length}`, sent: true };
  const deps: Deps = {
    db: env.DB,
    config: loadConfig({ ...env, BOT_MODE: "live", PROFESSOR_NUMBERS: PROFESSORS, ALLOWED_NUMBERS: "", ...options.vars } as unknown as Env),
    outbox: {
      sendText: async (to, body) => (sent.push({ kind: "text", to, body }), result()),
      sendTemplate: async (to, body, params) => (sent.push({ kind: "template", to, body, params }), result()),
      typing: async () => {},
    },
    claude: options.claude ?? {
      create: async (req) => {
        requests.push(req);
        throw new Error("Claude não configurado no teste");
      },
    },
    baseMd: "BASE DE TESTE: plano mensal R$ 999.",
    now: () => clock.now,
    sleep: async (ms) => void sleeps.push(ms),
  };
  return { deps, sent, requests, sleeps };
}

export async function clearDb(): Promise<void> {
  await env.DB.batch(
    ["handoffs", "tasks", "contacts", "conversations", "messages", "events_raw"].map((t) => env.DB.prepare(`DELETE FROM ${t}`)),
  );
}

import { isAllowed, loadConfig } from "../config/config";
import { recordEvent } from "../store/events";
import { recordHistory } from "../store/history";
import { businessPhoneOf, parseEvent, type BotEvent } from "./parse";
import { verifySignature } from "./signature";

export interface WebhookDeps {
  now(): Date;
  /** Entrega mensagens e ecos ao Durable Object do contato. */
  dispatch(event: Extract<BotEvent, { kind: "inbound" | "echo" }>): Promise<void>;
}

/** POST /webhook/ycloud: valida, grava, deduplica e encaminha. Responde rápido; o resto segue em waitUntil. */
export async function handleWebhook(request: Request, env: Env, ctx: ExecutionContext, deps: WebhookDeps): Promise<Response> {
  const rawBody = await request.text();
  const now = deps.now();
  if (!(await verifySignature(request.headers.get("YCloud-Signature"), rawBody, env.YCLOUD_WEBHOOK_SECRET, now))) {
    return new Response("invalid signature", { status: 401 });
  }

  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
    return new Response("invalid json", { status: 400 });
  }

  const event = parseEvent(json);
  const key = eventKey(json, event);
  const isNew = await recordEvent(env.DB, key, typeof (json as { type?: unknown }).type === "string" ? (json as { type: string }).type : "unknown", rawBody, now);
  if (!isNew) return new Response("ok");

  ctx.waitUntil(route(env, deps, json, event));
  return new Response("ok");
}

async function route(env: Env, deps: WebhookDeps, json: unknown, event: BotEvent): Promise<void> {
  const config = loadConfig(env);

  const business = businessPhoneOf(json);
  if (config.businessPhone && business && business !== config.businessPhone) return;

  if (event.kind === "history") {
    await recordHistory(env.DB, event.raw);
    return;
  }
  const contact = event.kind === "inbound" ? event.msg.waId : event.kind === "echo" ? event.waId : null;
  if (contact === null) return; // status e ignored: só ficam em events_raw.
  // Professores recebem os avisos por este número: o que eles escrevem aqui não vai para o bot.
  if (config.professorNumbers.includes(contact)) return;
  if (isAllowed(config, contact)) await deps.dispatch(event as Extract<BotEvent, { kind: "inbound" | "echo" }>);
}

/** Chave de deduplicação: id do evento da YCloud; sem ele, o wamid. */
function eventKey(json: unknown, event: BotEvent): string {
  const id = (json as { id?: unknown }).id;
  if (typeof id === "string" && id !== "") return id;
  if (event.kind === "inbound") return `wamid:${event.msg.wamid}`;
  if (event.kind === "echo" || event.kind === "status") return `wamid:${event.wamid}:${event.kind}`;
  return `sem-id:${crypto.randomUUID()}`;
}

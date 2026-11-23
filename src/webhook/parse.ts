import { digitsOnly } from "../config/config";
import type { InboundMessage, InboundType } from "../types";

export type BotEvent =
  | { kind: "inbound"; msg: InboundMessage }
  | { kind: "echo"; waId: string; wamid: string; text?: string; at: Date }
  | { kind: "status"; wamid: string; status: string }
  | { kind: "history"; raw: unknown }
  | { kind: "ignored"; type: string };

type Json = Record<string, unknown>;

const DIRECT_TYPES: readonly InboundType[] = ["text", "audio", "image", "video", "document", "sticker", "reaction"];

/** Converte o payload do webhook da YCloud no evento que o bot entende. Não lança. */
export function parseEvent(json: unknown): BotEvent {
  const event = asObject(json);
  const type = typeof event.type === "string" ? event.type : "";

  switch (type) {
    case "whatsapp.inbound_message.received": {
      const m = asObject(event.whatsappInboundMessage);
      const from = str(m.from);
      if (!from) return { kind: "ignored", type };
      return { kind: "inbound", msg: toInbound(m, event) };
    }
    case "whatsapp.smb.message.echoes": {
      const m = asObject(event.whatsappMessage);
      const to = str(m.to);
      if (!to) return { kind: "ignored", type };
      const text = str(asObject(m.text).body);
      return { kind: "echo", waId: digitsOnly(to), wamid: str(m.wamid) ?? str(m.id) ?? "", ...(text ? { text } : {}), at: toDate(m.sendTime ?? m.createTime ?? event.createTime) };
    }
    case "whatsapp.message.updated": {
      const m = asObject(event.whatsappMessage);
      return { kind: "status", wamid: str(m.wamid) ?? str(m.id) ?? "", status: str(m.status) ?? "" };
    }
    case "whatsapp.smb.history":
      return { kind: "history", raw: json };
    default:
      return { kind: "ignored", type };
  }
}

/** Número da empresa no evento (para separar CTs no futuro), só dígitos. */
export function businessPhoneOf(json: unknown): string | null {
  const event = asObject(json);
  const inbound = asObject(event.whatsappInboundMessage);
  const outbound = asObject(event.whatsappMessage);
  const phone = str(inbound.to) ?? str(outbound.from);
  return phone ? digitsOnly(phone) : null;
}

function toInbound(m: Json, event: Json): InboundMessage {
  const rawType = str(m.type) ?? "other";
  let type: InboundType = (DIRECT_TYPES as readonly string[]).includes(rawType) ? (rawType as InboundType) : "other";
  let text = str(asObject(m.text).body);

  // Botões e listas: o título escolhido vira texto.
  const interactive = asObject(m.interactive);
  const choice = str(asObject(interactive.button_reply).title) ?? str(asObject(interactive.list_reply).title) ?? str(asObject(m.button).text);
  if (choice) {
    type = "text";
    text = choice;
  }

  const name = str(asObject(m.customerProfile).name);
  return {
    waId: digitsOnly(str(m.from) ?? ""),
    wamid: str(m.wamid) ?? str(m.id) ?? "",
    ...(str(m.id) ? { ycloudId: str(m.id) } : {}),
    ...(name ? { contactName: name } : {}),
    type,
    ...(text !== undefined ? { text } : {}),
    at: toDate(m.sendTime ?? event.createTime),
  };
}

function asObject(value: unknown): Json {
  return typeof value === "object" && value !== null ? (value as Json) : {};
}

function str(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined;
}

function toDate(value: unknown): Date {
  const date = typeof value === "string" ? new Date(value) : new Date(NaN);
  return Number.isNaN(date.getTime()) ? new Date() : date;
}

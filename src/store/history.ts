import { digitsOnly } from "../config/config";

type Json = Record<string, unknown>;

/** Guarda uma mensagem do histórico enviado após a conexão, só para medir volume. */
export async function recordHistory(db: D1Database, raw: unknown): Promise<void> {
  const event = (raw ?? {}) as Json;
  const inbound = event.whatsappInboundMessage as Json | undefined;
  const outbound = event.whatsappMessage as Json | undefined;
  const m = inbound ?? outbound;
  if (!m) return; // evento só de progresso

  const contact = inbound ? m.from : m.to;
  const sentAt = typeof m.sendTime === "string" ? Date.parse(m.sendTime) : NaN;
  await db
    .prepare("INSERT INTO history_import (wa_id, direction, type, sent_at, payload) VALUES (?, ?, ?, ?, ?)")
    .bind(
      typeof contact === "string" ? digitsOnly(contact) : null,
      inbound ? "in" : "out",
      typeof m.type === "string" ? m.type : null,
      Number.isNaN(sentAt) ? null : sentAt,
      JSON.stringify(raw),
    )
    .run();
}

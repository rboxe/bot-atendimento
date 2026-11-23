import type { Contact } from "../types";

interface ContactRow {
  wa_id: string;
  first_seen_at: number;
  last_inbound_at: number | null;
  opted_out: number;
  paused_until: number | null;
}

/** Cria o contato se não existir e registra a mensagem recebida em `at`. */
export async function upsertContact(db: D1Database, waId: string, at: Date): Promise<Contact> {
  const row = await db
    .prepare(
      `INSERT INTO contacts (wa_id, first_seen_at, last_inbound_at) VALUES (?1, ?2, ?2)
       ON CONFLICT (wa_id) DO UPDATE SET last_inbound_at = excluded.last_inbound_at
       RETURNING wa_id, first_seen_at, last_inbound_at, opted_out, paused_until`,
    )
    .bind(waId, at.getTime())
    .first<ContactRow>();
  if (!row) throw new Error(`upsertContact não devolveu o contato ${waId}`);
  return toContact(row);
}

/** Lê o contato sem alterar nada. */
export async function getContact(db: D1Database, waId: string): Promise<Contact | null> {
  const row = await db
    .prepare("SELECT wa_id, first_seen_at, last_inbound_at, opted_out, paused_until FROM contacts WHERE wa_id = ?")
    .bind(waId)
    .first<ContactRow>();
  return row ? toContact(row) : null;
}

function toContact(row: ContactRow): Contact {
  return {
    waId: row.wa_id,
    firstSeenAt: new Date(row.first_seen_at),
    lastInboundAt: row.last_inbound_at === null ? null : new Date(row.last_inbound_at),
    optedOut: row.opted_out === 1,
    pausedUntil: row.paused_until === null ? null : new Date(row.paused_until),
  };
}

export async function setOptOut(db: D1Database, waId: string, value: boolean): Promise<void> {
  await db.prepare("UPDATE contacts SET opted_out = ? WHERE wa_id = ?").bind(value ? 1 : 0, waId).run();
}

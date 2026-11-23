import type { NewMessage, StoredMessage } from "../types";

/** Grava a mensagem. Devolve false se o wamid já existia (webhook repetido). */
export async function insertMessage(db: D1Database, m: NewMessage): Promise<boolean> {
  const result = await db
    .prepare(
      `INSERT INTO messages (conversation_id, direction, type, text, wamid, created_at, meta)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT DO NOTHING`,
    )
    .bind(m.conversationId, m.direction, m.type, m.text, m.wamid, m.createdAt.getTime(), m.meta ? JSON.stringify(m.meta) : null)
    .run();
  return result.meta.changes > 0;
}

interface MessageRow {
  id: number;
  conversation_id: number;
  direction: StoredMessage["direction"];
  type: string;
  text: string | null;
  wamid: string | null;
  created_at: number;
  meta: string | null;
}

/** Últimas `limit` mensagens da conversa, em ordem cronológica. */
export async function recentMessages(db: D1Database, conversationId: number, limit: number): Promise<StoredMessage[]> {
  const { results } = await db
    .prepare("SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at DESC, id DESC LIMIT ?")
    .bind(conversationId, limit)
    .all<MessageRow>();
  return results.reverse().map((r) => ({
    id: r.id,
    conversationId: r.conversation_id,
    direction: r.direction,
    type: r.type,
    text: r.text,
    wamid: r.wamid,
    createdAt: new Date(r.created_at),
    meta: r.meta ? (JSON.parse(r.meta) as Record<string, unknown>) : undefined,
  }));
}

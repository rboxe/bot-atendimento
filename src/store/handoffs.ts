/** Abre um handoff e pausa o contato até `pausedUntil`. Devolve o id do handoff. */
export async function openHandoff(
  db: D1Database,
  conversationId: number,
  waId: string,
  reason: string,
  pausedUntil: Date,
  createdAt: Date,
): Promise<number> {
  const [insert] = await db.batch<{ id: number }>([
    db
      .prepare("INSERT INTO handoffs (conversation_id, wa_id, reason, created_at, paused_until) VALUES (?, ?, ?, ?, ?) RETURNING id")
      .bind(conversationId, waId, reason, createdAt.getTime(), pausedUntil.getTime()),
    db.prepare("UPDATE contacts SET paused_until = ? WHERE wa_id = ?").bind(pausedUntil.getTime(), waId),
  ]);
  const id = insert?.results[0]?.id;
  if (id === undefined) throw new Error(`openHandoff não devolveu id para ${waId}`);
  return id;
}

/** Define a pausa do contato até `until` (usado a cada eco do professor). */
export async function renewPause(db: D1Database, waId: string, until: Date): Promise<void> {
  await db.prepare("UPDATE contacts SET paused_until = ? WHERE wa_id = ?").bind(until.getTime(), waId).run();
}

/** Data em que a pausa termina, ou null se não há pausa ativa em `at`. */
export async function activePause(db: D1Database, waId: string, at: Date): Promise<Date | null> {
  const row = await db
    .prepare("SELECT paused_until FROM contacts WHERE wa_id = ? AND paused_until > ?")
    .bind(waId, at.getTime())
    .first<{ paused_until: number }>();
  return row ? new Date(row.paused_until) : null;
}

/** Marca como resolvidos os handoffs abertos do contato. Devolve quantos foram fechados. */
export async function resolveHandoffs(db: D1Database, waId: string, at: Date): Promise<number> {
  const result = await db
    .prepare("UPDATE handoffs SET resolved_at = ? WHERE wa_id = ? AND resolved_at IS NULL")
    .bind(at.getTime(), waId)
    .run();
  return result.meta.changes;
}

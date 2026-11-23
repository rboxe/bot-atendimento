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

/** Define a pausa do contato até `until` (usado a cada eco do professor). Cria o contato se preciso. */
export async function renewPause(db: D1Database, waId: string, until: Date, at: Date = new Date()): Promise<void> {
  await db
    .prepare(
      `INSERT INTO contacts (wa_id, first_seen_at, paused_until) VALUES (?, ?, ?)
       ON CONFLICT (wa_id) DO UPDATE SET paused_until = excluded.paused_until`,
    )
    .bind(waId, at.getTime(), until.getTime())
    .run();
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

export interface OpenHandoff {
  id: number;
  waId: string;
  firstAlertAt: Date | null;
}

/** Handoffs ainda sem resposta do professor. */
export async function openHandoffs(db: D1Database): Promise<OpenHandoff[]> {
  const { results } = await db
    .prepare("SELECT id, wa_id, first_alert_at FROM handoffs WHERE resolved_at IS NULL ORDER BY created_at")
    .all<{ id: number; wa_id: string; first_alert_at: number | null }>();
  return results.map((r) => ({ id: r.id, waId: r.wa_id, firstAlertAt: r.first_alert_at === null ? null : new Date(r.first_alert_at) }));
}

/** Momento do último aviso enviado aos professores, ou null se nunca houve. */
export async function lastAlertAt(db: D1Database): Promise<Date | null> {
  const row = await db.prepare("SELECT MAX(last_alert_at) AS last FROM handoffs").first<{ last: number | null }>();
  return row?.last ? new Date(row.last) : null;
}

export async function isHandoffOpen(db: D1Database, id: number): Promise<boolean> {
  const row = await db.prepare("SELECT resolved_at FROM handoffs WHERE id = ?").bind(id).first<{ resolved_at: number | null }>();
  return row !== null && row.resolved_at === null;
}

/** Registra que os handoffs foram avisados em `at`. */
export async function markAlerted(db: D1Database, ids: number[], at: Date): Promise<void> {
  if (ids.length === 0) return;
  await db.batch(
    ids.map((id) =>
      db
        .prepare("UPDATE handoffs SET first_alert_at = COALESCE(first_alert_at, ?1), last_alert_at = ?1 WHERE id = ?2")
        .bind(at.getTime(), id),
    ),
  );
}

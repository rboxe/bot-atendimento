/** Abre um handoff (conversa passada ao professor). Não pausa o bot: só o eco do professor pausa. */
export async function openHandoff(
  db: D1Database,
  conversationId: number,
  waId: string,
  reason: string,
  createdAt: Date,
  summary: string | null = null,
): Promise<number> {
  const row = await db
    .prepare("INSERT INTO handoffs (conversation_id, wa_id, reason, created_at, paused_until, summary) VALUES (?1, ?2, ?3, ?4, ?4, ?5) RETURNING id")
    .bind(conversationId, waId, reason, createdAt.getTime(), summary)
    .first<{ id: number }>();
  if (!row) throw new Error(`openHandoff não devolveu id para ${waId}`);
  return row.id;
}

export interface HandoffInfo {
  id: number;
  waId: string;
  reason: string;
  summary: string | null;
  open: boolean;
  firstAlertAt: Date | null;
}

export async function getHandoff(db: D1Database, id: number): Promise<HandoffInfo | null> {
  const row = await db
    .prepare("SELECT id, wa_id, reason, summary, resolved_at, first_alert_at FROM handoffs WHERE id = ?")
    .bind(id)
    .first<{ id: number; wa_id: string; reason: string; summary: string | null; resolved_at: number | null; first_alert_at: number | null }>();
  if (!row) return null;
  return {
    id: row.id,
    waId: row.wa_id,
    reason: row.reason,
    summary: row.summary,
    open: row.resolved_at === null,
    firstAlertAt: row.first_alert_at === null ? null : new Date(row.first_alert_at),
  };
}

/** Há handoff do contato esperando resposta do professor? */
export async function hasOpenHandoff(db: D1Database, waId: string): Promise<boolean> {
  const row = await db.prepare("SELECT 1 AS x FROM handoffs WHERE wa_id = ? AND resolved_at IS NULL LIMIT 1").bind(waId).first();
  return row !== null;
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

/** Fecha handoffs abertos criados antes de `cutoff`. Devolve quantos foram fechados. */
export async function resolveHandoffsOlderThan(db: D1Database, cutoff: Date, at: Date): Promise<number> {
  const result = await db
    .prepare("UPDATE handoffs SET resolved_at = ? WHERE resolved_at IS NULL AND created_at < ?")
    .bind(at.getTime(), cutoff.getTime())
    .run();
  return result.meta.changes;
}

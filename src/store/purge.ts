const DAY_MS = 24 * 60 * 60 * 1000;
const EVENTS_RETENTION_DAYS = 7;

/** Apaga mensagens com mais de `retentionDays` dias e eventos brutos com mais de 7 dias. */
export async function purgeOld(db: D1Database, at: Date, retentionDays: number): Promise<void> {
  const now = at.getTime();
  await db.batch([
    db.prepare("DELETE FROM messages WHERE created_at < ?").bind(now - retentionDays * DAY_MS),
    db.prepare("DELETE FROM events_raw WHERE received_at < ?").bind(now - EVENTS_RETENTION_DAYS * DAY_MS),
  ]);
}

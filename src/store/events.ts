/** Guarda o webhook bruto. Devolve false se a chave já existia (reenvio da YCloud). */
export async function recordEvent(db: D1Database, key: string, type: string, payload: string, receivedAt: Date): Promise<boolean> {
  const result = await db
    .prepare("INSERT INTO events_raw (event_key, type, received_at, payload) VALUES (?, ?, ?, ?) ON CONFLICT (event_key) DO NOTHING")
    .bind(key, type, receivedAt.getTime(), payload)
    .run();
  return result.meta.changes > 0;
}

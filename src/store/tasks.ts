import type { NewTask, Task, TaskKind, TaskStatus } from "../types";

export async function scheduleTask(db: D1Database, t: NewTask, createdAt: Date = new Date()): Promise<number> {
  const row = await db
    .prepare("INSERT INTO tasks (kind, wa_id, due_at, payload, created_at) VALUES (?, ?, ?, ?, ?) RETURNING id")
    .bind(t.kind, t.waId, t.dueAt.getTime(), JSON.stringify(t.payload), createdAt.getTime())
    .first<{ id: number }>();
  if (!row) throw new Error(`scheduleTask não devolveu id para ${t.waId}`);
  return row.id;
}

/** Cancela as tarefas pendentes do tipo `kind` do contato. */
export async function cancelTasks(db: D1Database, waId: string, kind: TaskKind): Promise<void> {
  await db
    .prepare("UPDATE tasks SET status = 'cancelled' WHERE wa_id = ? AND kind = ? AND status = 'pending'")
    .bind(waId, kind)
    .run();
}

interface TaskRow {
  id: number;
  kind: TaskKind;
  wa_id: string;
  due_at: number;
  status: TaskStatus;
  payload: string;
}

/** Tarefas pendentes vencidas em `at`, das mais antigas para as mais novas. */
export async function dueTasks(db: D1Database, at: Date, limit: number): Promise<Task[]> {
  const { results } = await db
    .prepare("SELECT * FROM tasks WHERE status = 'pending' AND due_at <= ? ORDER BY due_at LIMIT ?")
    .bind(at.getTime(), limit)
    .all<TaskRow>();
  return results.map((r) => ({
    id: r.id,
    kind: r.kind,
    waId: r.wa_id,
    dueAt: new Date(r.due_at),
    status: r.status,
    payload: JSON.parse(r.payload) as Record<string, unknown>,
  }));
}

export async function finishTask(db: D1Database, id: number, status: Exclude<TaskStatus, "pending">): Promise<void> {
  await db.prepare("UPDATE tasks SET status = ? WHERE id = ?").bind(status, id).run();
}

export async function rescheduleTask(db: D1Database, id: number, dueAt: Date): Promise<void> {
  await db.prepare("UPDATE tasks SET due_at = ? WHERE id = ?").bind(dueAt.getTime(), id).run();
}

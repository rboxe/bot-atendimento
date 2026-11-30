import { COPY } from "../copy";
import type { Deps } from "../deps";
import { currentConversation, setStage } from "../store/conversations";
import { hasOpenHandoff, isHandoffOpen, lastAlertAt, markAlerted, openHandoff, openHandoffs, renewPause, resolveHandoffs } from "../store/handoffs";
import { insertMessage } from "../store/messages";
import { cancelTasks, finishTask, rescheduleTask, scheduleTask } from "../store/tasks";
import type { Task } from "../types";

const MIN_MS = 60_000;
const HOUR_MS = 60 * MIN_MS;

/**
 * Passa a conversa para o professor: avisa o lead e agenda o aviso aos professores. Não pausa o bot.
 * Se já há escalação aberta para o contato, não repete a mensagem nem o aviso. Devolve se escalou agora.
 */
export async function escalate(deps: Deps, waId: string, conversationId: number, reason: string, leadMessage?: string): Promise<boolean> {
  if (await hasOpenHandoff(deps.db, waId)) return false;

  const now = deps.now();
  const text = leadMessage ?? COPY.escalate;
  const result = await deps.outbox.sendText(waId, text);
  await insertMessage(deps.db, {
    conversationId,
    direction: "bot",
    type: "text",
    text,
    wamid: result.wamid,
    createdAt: now,
    meta: { escalation: reason, ...(result.sent ? {} : { shadow: true }) },
  });

  const handoffId = await openHandoff(deps.db, conversationId, waId, reason, now);
  await setStage(deps.db, conversationId, "humano");
  await cancelTasks(deps.db, waId, "followup");
  await scheduleTask(deps.db, { kind: "alert", waId, dueAt: now, payload: { handoffId } }, now);
  return true;
}

/** Professor respondeu pelo app: grava, renova a pausa e encerra os avisos pendentes. */
export async function onEcho(deps: Deps, waId: string, wamid: string, text: string | undefined, at: Date): Promise<void> {
  const conversation = await currentConversation(deps.db, waId, at);
  await insertMessage(deps.db, { conversationId: conversation.id, direction: "human", type: "text", text: text ?? null, wamid, createdAt: at });
  await renewPause(deps.db, waId, new Date(at.getTime() + deps.config.humanPauseHours * HOUR_MS), at);
  await resolveHandoffs(deps.db, waId, at);
  for (const kind of ["alert", "realert", "followup"] as const) await cancelTasks(deps.db, waId, kind);
}

/**
 * Executa tarefas de aviso vencidas. Um aviso por vez para todos os professores, com o total de
 * conversas pendentes, respeitando o intervalo mínimo. Reaviso uma única vez por handoff.
 */
export async function runAlerts(deps: Deps, tasks: Task[]): Promise<void> {
  const alertTasks = tasks.filter((t) => t.kind === "alert" || t.kind === "realert");
  if (alertTasks.length === 0) return;
  const now = deps.now();

  const last = await lastAlertAt(deps.db);
  const cooldownEnd = last ? last.getTime() + deps.config.alertCooldownMin * MIN_MS : 0;
  if (now.getTime() < cooldownEnd) {
    for (const task of alertTasks) await rescheduleTask(deps.db, task.id, new Date(cooldownEnd));
    return;
  }

  // Reavisos de handoffs já resolvidos não contam.
  const live: Task[] = [];
  for (const task of alertTasks) {
    const handoffId = Number(task.payload.handoffId);
    if (task.kind === "realert" && !(Number.isFinite(handoffId) && (await isHandoffOpen(deps.db, handoffId)))) {
      await finishTask(deps.db, task.id, "skipped");
    } else {
      live.push(task);
    }
  }
  if (live.length === 0) return;

  const pending = await openHandoffs(deps.db);
  if (pending.length > 0) {
    if (deps.config.professorNumbers.length === 0) console.warn("PROFESSOR_NUMBERS vazio: aviso não enviado");
    for (const professor of deps.config.professorNumbers) {
      await deps.outbox.sendTemplate(professor, deps.config.templateAlertName, [String(pending.length)]);
    }
    await markAlerted(deps.db, pending.map((h) => h.id), now);
    for (const handoff of pending.filter((h) => h.firstAlertAt === null)) {
      await scheduleTask(
        deps.db,
        { kind: "realert", waId: handoff.waId, dueAt: new Date(now.getTime() + deps.config.realertAfterMin * MIN_MS), payload: { handoffId: handoff.id } },
        now,
      );
    }
  }
  for (const task of live) await finishTask(deps.db, task.id, pending.length > 0 ? "done" : "skipped");
}

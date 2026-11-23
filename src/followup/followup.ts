import { COPY } from "../copy";
import type { Deps } from "../deps";
import { getContact } from "../store/contacts";
import { latestConversation } from "../store/conversations";
import { activePause } from "../store/handoffs";
import { insertMessage } from "../store/messages";
import { cancelTasks, finishTask, scheduleTask } from "../store/tasks";
import type { Task } from "../types";

const HOUR_MS = 60 * 60_000;
const SERVICE_WINDOW_MS = 24 * HOUR_MS;

/** Agenda o único follow-up do contato, FOLLOWUP_AFTER_HOURS depois da última resposta do bot. */
export async function scheduleFollowup(deps: Deps, waId: string, lastBotAt: Date): Promise<void> {
  await cancelTasks(deps.db, waId, "followup");
  await scheduleTask(
    deps.db,
    { kind: "followup", waId, dueAt: new Date(lastBotAt.getTime() + deps.config.followupAfterHours * HOUR_MS), payload: { scheduledAt: lastBotAt.getTime() } },
    deps.now(),
  );
}

/** Envia o follow-up se ainda fizer sentido e marca a tarefa. Nunca fora da janela de 24 h. */
export async function sendFollowup(deps: Deps, task: Task): Promise<"sent" | "skipped"> {
  const now = deps.now();
  const skip = async () => {
    await finishTask(deps.db, task.id, "skipped");
    return "skipped" as const;
  };

  const contact = await getContact(deps.db, task.waId);
  const conversation = await latestConversation(deps.db, task.waId);
  if (!contact || !conversation || contact.optedOut) return skip();
  if (await activePause(deps.db, task.waId, now)) return skip();
  if (conversation.stage === "aluno" || conversation.stage === "humano") return skip();

  const scheduledAt = Number(task.payload.scheduledAt ?? 0);
  const lastInbound = contact.lastInboundAt?.getTime() ?? 0;
  if (lastInbound > scheduledAt) return skip(); // o lead respondeu depois
  if (now.getTime() - lastInbound > SERVICE_WINDOW_MS) return skip(); // fora da janela da Meta

  try {
    const result = await deps.outbox.sendText(task.waId, COPY.followup);
    await insertMessage(deps.db, {
      conversationId: conversation.id,
      direction: "bot",
      type: "text",
      text: COPY.followup,
      wamid: result.wamid,
      createdAt: now,
      meta: { followup: true, ...(result.sent ? {} : { shadow: true }) },
    });
  } catch (error) {
    console.error("falha ao enviar follow-up", error);
    return skip();
  }
  await finishTask(deps.db, task.id, "done");
  return "sent";
}

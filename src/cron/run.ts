import type { Deps } from "../deps";
import { sendFollowup } from "../followup/followup";
import { closeStaleHandoffs, runAlerts } from "../handoff/handoff";
import { purgeOld } from "../store/purge";
import { dueTasks } from "../store/tasks";

const MAX_TASKS_PER_RUN = 50;

/** Roda a cada 5 minutos: follow-ups e avisos vencidos, fecha escalações antigas e a limpeza diária às 03:00 local. */
export async function runCron(deps: Deps): Promise<void> {
  const now = deps.now();
  const tasks = await dueTasks(deps.db, now, MAX_TASKS_PER_RUN);

  for (const task of tasks.filter((t) => t.kind === "followup")) {
    await sendFollowup(deps, task);
  }

  try {
    await runAlerts(deps, tasks.filter((t) => t.kind === "alert" || t.kind === "realert"));
  } catch (error) {
    console.error("falha ao enviar avisos; tenta de novo na próxima rodada", error);
  }

  await closeStaleHandoffs(deps);

  if (isPurgeWindow(now, deps.config.timezone)) {
    await purgeOld(deps.db, now, deps.config.retentionDays);
  }
}

/** Entre 03:00 e 03:04 no fuso configurado: o cron de 5 minutos cai aqui uma vez por dia. */
function isPurgeWindow(now: Date, timezone: string): boolean {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const hour = Number(parts.find((p) => p.type === "hour")?.value);
  const minute = Number(parts.find((p) => p.type === "minute")?.value);
  return hour === 3 && minute < 5;
}

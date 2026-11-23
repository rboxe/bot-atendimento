import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { COPY } from "../src/copy";
import { scheduleFollowup, sendFollowup } from "../src/followup/followup";
import { setOptOut, upsertContact } from "../src/store/contacts";
import { currentConversation } from "../src/store/conversations";
import { dueTasks } from "../src/store/tasks";
import { clearDb, makeDeps } from "./helpers/deps";

const HOUR = 60 * 60_000;
const t0 = new Date("2026-11-23T15:00:00Z");
const at = (ms: number) => new Date(t0.getTime() + ms);

beforeEach(clearDb);

async function leadWithFollowup(waId: string) {
  const clock = { now: t0 };
  const ctx = makeDeps(clock);
  await upsertContact(env.DB, waId, t0);
  await currentConversation(env.DB, waId, t0);
  await scheduleFollowup(ctx.deps, waId, t0);
  return { ...ctx, clock };
}

describe("scheduleFollowup", () => {
  it("agenda para 20 h depois e substitui o anterior", async () => {
    const { deps } = await leadWithFollowup("5527911120001");
    await scheduleFollowup(deps, "5527911120001", at(HOUR));
    const tasks = await dueTasks(env.DB, at(48 * HOUR), 10);
    expect(tasks.map((t) => t.dueAt.getTime())).toEqual([at(21 * HOUR).getTime()]);
  });
});

describe("sendFollowup", () => {
  it("envia o texto fixo quando o lead não respondeu", async () => {
    const { deps, sent, clock } = await leadWithFollowup("5527911120002");
    clock.now = at(20 * HOUR);
    const [task] = await dueTasks(env.DB, clock.now, 10);
    expect(await sendFollowup(deps, task!)).toBe("sent");
    expect(sent).toEqual([{ kind: "text", to: "5527911120002", body: COPY.followup }]);
  });

  it("pula se o lead respondeu depois do agendamento", async () => {
    const { deps, sent, clock } = await leadWithFollowup("5527911120003");
    await upsertContact(env.DB, "5527911120003", at(2 * HOUR));
    clock.now = at(20 * HOUR);
    const [task] = await dueTasks(env.DB, clock.now, 10);
    expect(await sendFollowup(deps, task!)).toBe("skipped");
    expect(sent).toEqual([]);
  });

  it("pula se o contato pediu opt-out", async () => {
    const { deps, sent, clock } = await leadWithFollowup("5527911120004");
    await setOptOut(env.DB, "5527911120004", true);
    clock.now = at(20 * HOUR);
    const [task] = await dueTasks(env.DB, clock.now, 10);
    expect(await sendFollowup(deps, task!)).toBe("skipped");
    expect(sent).toEqual([]);
  });

  it("pula se já passaram 24 h da última mensagem do lead", async () => {
    const { deps, sent, clock } = await leadWithFollowup("5527911120005");
    clock.now = at(25 * HOUR);
    const [task] = await dueTasks(env.DB, clock.now, 10);
    expect(await sendFollowup(deps, task!)).toBe("skipped");
    expect(sent).toEqual([]);
  });
});

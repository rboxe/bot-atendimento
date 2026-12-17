import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { runCron } from "../src/cron/run";
import { currentConversation } from "../src/store/conversations";
import { insertMessage } from "../src/store/messages";
import { upsertContact } from "../src/store/contacts";
import { scheduleFollowup } from "../src/followup/followup";
import { escalate } from "../src/handoff/handoff";
import { clearDb, makeDeps } from "./helpers/deps";

const DAY = 24 * 60 * 60_000;

beforeEach(clearDb);

async function oldMessage(now: Date) {
  const conv = await currentConversation(env.DB, "5527911130001", now);
  await insertMessage(env.DB, { conversationId: conv.id, direction: "in", type: "text", text: "antiga", wamid: `wamid.old${now.getTime()}`, createdAt: new Date(now.getTime() - 100 * DAY) });
}

const countMessages = async () => (await env.DB.prepare("SELECT COUNT(*) AS n FROM messages").first<{ n: number }>())?.n;

describe("runCron", () => {
  it("às 03:02 (horário de São Paulo) faz a limpeza diária", async () => {
    const now = new Date("2026-11-24T06:02:00Z");
    await oldMessage(now);
    await runCron(makeDeps({ now }).deps);
    expect(await countMessages()).toBe(0);
  });

  it("às 10:00 não faz a limpeza", async () => {
    const now = new Date("2026-11-24T13:00:00Z");
    await oldMessage(now);
    await runCron(makeDeps({ now }).deps);
    expect(await countMessages()).toBe(1);
  });

  it("executa o follow-up vencido", async () => {
    const t0 = new Date("2026-11-23T15:00:00Z");
    const clock = { now: t0 };
    const { deps, sent } = makeDeps(clock);
    await upsertContact(env.DB, "5527911130002", t0);
    await currentConversation(env.DB, "5527911130002", t0);
    await scheduleFollowup(deps, "5527911130002", t0);
    clock.now = new Date(t0.getTime() + 20 * 60 * 60_000);
    await runCron(deps);
    expect(sent.map((s) => s.to)).toEqual(["5527911130002"]);
  });
  it("fecha escalações abertas há mais de 24 h", async () => {
    const t0 = new Date("2026-11-23T15:00:00Z");
    const clock = { now: t0 };
    const { deps } = makeDeps(clock);
    await upsertContact(env.DB, "5527911130003", t0);
    const conv = await currentConversation(env.DB, "5527911130003", t0);
    await escalate(deps, "5527911130003", conv.id, "cancelamento", undefined, "Pedido de cancelamento");
    clock.now = new Date(t0.getTime() + 25 * 60 * 60_000);
    await runCron(deps);
    const open = await env.DB.prepare("SELECT COUNT(*) AS n FROM handoffs WHERE resolved_at IS NULL").first<{ n: number }>();
    expect(open?.n).toBe(0);
  });
});

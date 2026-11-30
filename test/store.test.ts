import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { currentConversation, bumpBotReplies } from "../src/store/conversations";
import { insertMessage, recentMessages } from "../src/store/messages";
import { activePause, hasOpenHandoff, openHandoff, renewPause, resolveHandoffs } from "../src/store/handoffs";
import { cancelTasks, dueTasks, finishTask, scheduleTask } from "../src/store/tasks";
import { recordEvent } from "../src/store/events";
import { setOptOut, upsertContact } from "../src/store/contacts";
import { purgeOld } from "../src/store/purge";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const t0 = new Date("2026-11-23T12:00:00Z");
const at = (ms: number) => new Date(t0.getTime() + ms);

describe("contatos", () => {
  it("upsertContact cria e depois mantém o contato, e setOptOut marca opt-out", async () => {
    const first = await upsertContact(env.DB, "5527900000001", t0);
    expect(first.optedOut).toBe(false);
    await setOptOut(env.DB, "5527900000001", true);
    const again = await upsertContact(env.DB, "5527900000001", at(HOUR));
    expect(again.optedOut).toBe(true);
    expect(again.firstSeenAt.getTime()).toBe(t0.getTime());
  });
});

describe("mensagens", () => {
  it("insertMessage recusa wamid repetido", async () => {
    const conv = await currentConversation(env.DB, "5527900000002", t0);
    const msg = { conversationId: conv.id, direction: "in" as const, type: "text", text: "oi", wamid: "wamid.A", createdAt: t0 };
    expect(await insertMessage(env.DB, msg)).toBe(true);
    expect(await insertMessage(env.DB, msg)).toBe(false);
  });

  it("recentMessages devolve as últimas N em ordem cronológica", async () => {
    const conv = await currentConversation(env.DB, "5527900000012", t0);
    for (const [i, text] of ["um", "dois", "três"].entries()) {
      await insertMessage(env.DB, { conversationId: conv.id, direction: "in", type: "text", text, wamid: `wamid.r${i}`, createdAt: at(i * HOUR) });
    }
    const last2 = await recentMessages(env.DB, conv.id, 2);
    expect(last2.map((m) => m.text)).toEqual(["dois", "três"]);
  });
});

describe("conversas", () => {
  it("abre conversa nova após 48 h sem atividade e mantém dentro desse prazo", async () => {
    const a = await currentConversation(env.DB, "5527900000003", t0);
    const b = await currentConversation(env.DB, "5527900000003", at(HOUR));
    expect(b.id).toBe(a.id);
    const c = await currentConversation(env.DB, "5527900000003", at(HOUR + 49 * HOUR));
    expect(c.id).not.toBe(a.id);
  });

  it("bumpBotReplies conta por dia local e zera quando o dia muda", async () => {
    const conv = await currentConversation(env.DB, "5527900000004", t0);
    expect(await bumpBotReplies(env.DB, conv.id, "2026-11-23")).toBe(1);
    expect(await bumpBotReplies(env.DB, conv.id, "2026-11-23")).toBe(2);
    expect(await bumpBotReplies(env.DB, conv.id, "2026-11-24")).toBe(1);
  });
});

describe("pausas", () => {
  it("activePause devolve a data antes do vencimento e null depois", async () => {
    await upsertContact(env.DB, "5527900000005", t0);
    await renewPause(env.DB, "5527900000005", at(12 * HOUR));
    expect((await activePause(env.DB, "5527900000005", at(HOUR)))?.getTime()).toBe(at(12 * HOUR).getTime());
    expect(await activePause(env.DB, "5527900000005", at(13 * HOUR))).toBeNull();
  });

  it("openHandoff não pausa o contato e resolveHandoffs fecha os abertos", async () => {
    const conv = await currentConversation(env.DB, "5527900000006", t0);
    await upsertContact(env.DB, "5527900000006", t0);
    const id = await openHandoff(env.DB, conv.id, "5527900000006", "pre_filtro", t0);
    expect(id).toBeGreaterThan(0);
    expect(await activePause(env.DB, "5527900000006", at(HOUR))).toBeNull();
    expect(await hasOpenHandoff(env.DB, "5527900000006")).toBe(true);
    expect(await resolveHandoffs(env.DB, "5527900000006", at(2 * HOUR))).toBe(1);
    expect(await resolveHandoffs(env.DB, "5527900000006", at(3 * HOUR))).toBe(0);
  });
});

describe("tarefas", () => {
  it("dueTasks traz só tarefas vencidas e pendentes", async () => {
    const vencida = await scheduleTask(env.DB, { kind: "followup", waId: "5527900000007", dueAt: at(HOUR), payload: {} });
    const futura = await scheduleTask(env.DB, { kind: "followup", waId: "5527900000008", dueAt: at(5 * HOUR), payload: {} });
    const feita = await scheduleTask(env.DB, { kind: "alert", waId: "5527900000009", dueAt: at(HOUR), payload: {} });
    const cancelada = await scheduleTask(env.DB, { kind: "realert", waId: "5527900000010", dueAt: at(HOUR), payload: {} });
    await finishTask(env.DB, feita, "done");
    await cancelTasks(env.DB, "5527900000010", "realert");

    const ids = (await dueTasks(env.DB, at(2 * HOUR), 50)).map((t) => t.id);
    expect(ids).toContain(vencida);
    expect(ids).not.toContain(futura);
    expect(ids).not.toContain(feita);
    expect(ids).not.toContain(cancelada);
  });
});

describe("eventos", () => {
  it("recordEvent recusa chave repetida", async () => {
    expect(await recordEvent(env.DB, "evt_1", "whatsapp.inbound_message.received", "{}", t0)).toBe(true);
    expect(await recordEvent(env.DB, "evt_1", "whatsapp.inbound_message.received", "{}", t0)).toBe(false);
  });
});

describe("limpeza", () => {
  it("apaga mensagens além da retenção e eventos com mais de 7 dias", async () => {
    const now = at(100 * DAY);
    const conv = await currentConversation(env.DB, "5527900000011", now);
    await insertMessage(env.DB, { conversationId: conv.id, direction: "in", type: "text", text: "velha", wamid: "wamid.old", createdAt: new Date(now.getTime() - 91 * DAY) });
    await insertMessage(env.DB, { conversationId: conv.id, direction: "in", type: "text", text: "recente", wamid: "wamid.new", createdAt: new Date(now.getTime() - 89 * DAY) });
    await recordEvent(env.DB, "evt_old", "x", "{}", new Date(now.getTime() - 8 * DAY));
    await recordEvent(env.DB, "evt_new", "x", "{}", new Date(now.getTime() - 6 * DAY));

    await purgeOld(env.DB, now, 90);

    const msgs = await env.DB.prepare("SELECT wamid FROM messages WHERE conversation_id = ?").bind(conv.id).all<{ wamid: string }>();
    expect(msgs.results.map((r) => r.wamid)).toEqual(["wamid.new"]);
    const evs = await env.DB.prepare("SELECT event_key FROM events_raw WHERE event_key IN ('evt_old','evt_new')").all<{ event_key: string }>();
    expect(evs.results.map((r) => r.event_key)).toEqual(["evt_new"]);
  });
});

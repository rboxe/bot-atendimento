import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config/config";
import { COPY } from "../src/copy";
import type { Deps } from "../src/deps";
import { escalate, onEcho, runAlerts } from "../src/handoff/handoff";
import { currentConversation } from "../src/store/conversations";
import { activePause } from "../src/store/handoffs";
import { upsertContact } from "../src/store/contacts";
import { dueTasks, scheduleTask } from "../src/store/tasks";
import type { SendResult } from "../src/whatsapp/outbox";

const MIN = 60_000;
const HOUR = 60 * MIN;
const t0 = new Date("2026-11-23T15:00:00Z");
const at = (ms: number) => new Date(t0.getTime() + ms);

interface Sent {
  kind: "text" | "template";
  to: string;
  body: string;
  params?: string[];
}

function makeDeps(nowRef: { now: Date }) {
  const sent: Sent[] = [];
  const result = async (): Promise<SendResult> => ({ wamid: `wamid.out${sent.length}`, sent: true });
  const deps: Deps = {
    db: env.DB,
    config: loadConfig({ ...env, PROFESSOR_NUMBERS: "+5527933330001,+5527933330002", ALLOWED_NUMBERS: "" } as unknown as Env),
    outbox: {
      sendText: async (to, body) => (sent.push({ kind: "text", to, body }), result()),
      sendTemplate: async (to, body, params) => (sent.push({ kind: "template", to, body, params }), result()),
      typing: async () => {},
    },
    claude: { create: async () => { throw new Error("não usado"); } },
    baseMd: "",
    now: () => nowRef.now,
  };
  return { deps, sent };
}

async function newLead(waId: string, now: Date) {
  await upsertContact(env.DB, waId, now);
  return currentConversation(env.DB, waId, now);
}

beforeEach(async () => {
  await env.DB.batch(["handoffs", "tasks", "contacts", "conversations", "messages"].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
});

describe("escalate", () => {
  it("avisa o lead, pausa por 12 h e agenda um aviso", async () => {
    const clock = { now: t0 };
    const { deps, sent } = makeDeps(clock);
    const conv = await newLead("5527911110001", t0);
    await escalate(deps, "5527911110001", conv.id, "pre_filtro");

    expect(sent).toEqual([{ kind: "text", to: "5527911110001", body: COPY.escalate }]);
    expect((await activePause(env.DB, "5527911110001", at(HOUR)))?.getTime()).toBe(at(12 * HOUR).getTime());
    const tasks = await dueTasks(env.DB, at(1), 10);
    expect(tasks.map((t) => t.kind)).toEqual(["alert"]);
  });

  it("usa a mensagem do lead quando informada", async () => {
    const { deps, sent } = makeDeps({ now: t0 });
    const conv = await newLead("5527911110002", t0);
    await escalate(deps, "5527911110002", conv.id, "media", COPY.media);
    expect(sent[0]?.body).toBe(COPY.media);
  });
});

describe("onEcho", () => {
  it("renova a pausa a partir do eco e cancela avisos pendentes", async () => {
    const { deps } = makeDeps({ now: t0 });
    const conv = await newLead("5527911110003", t0);
    await escalate(deps, "5527911110003", conv.id, "pre_filtro");
    await scheduleTask(env.DB, { kind: "realert", waId: "5527911110003", dueAt: at(2 * HOUR), payload: {} });

    await onEcho(deps, "5527911110003", "wamid.echo1", "oi, sou o professor", at(HOUR));

    expect((await activePause(env.DB, "5527911110003", at(12 * HOUR)))?.getTime()).toBe(at(13 * HOUR).getTime());
    expect(await dueTasks(env.DB, at(24 * HOUR), 10)).toEqual([]);
    const human = await env.DB.prepare("SELECT COUNT(*) AS n FROM messages WHERE direction = 'human'").first<{ n: number }>();
    expect(human?.n).toBe(1);
  });

  it("pausa mesmo quando o contato nunca escreveu", async () => {
    const { deps } = makeDeps({ now: t0 });
    await onEcho(deps, "5527911110004", "wamid.echo2", "oi!", t0);
    expect(await activePause(env.DB, "5527911110004", at(HOUR))).not.toBeNull();
  });
});

describe("runAlerts", () => {
  it("3 conversas pendentes e 2 professores geram 2 avisos com o total 3", async () => {
    const clock = { now: t0 };
    const { deps, sent } = makeDeps(clock);
    for (const waId of ["5527911110011", "5527911110012", "5527911110013"]) {
      const conv = await newLead(waId, t0);
      await escalate(deps, waId, conv.id, "pre_filtro");
    }
    sent.length = 0;

    await runAlerts(deps, await dueTasks(env.DB, t0, 50));

    const templates = sent.filter((s) => s.kind === "template");
    expect(templates.map((s) => s.to).sort()).toEqual(["5527933330001", "5527933330002"]);
    expect(templates.every((s) => s.body === "aviso_professor" && s.params?.[0] === "3")).toBe(true);
  });

  it("novo aviso dentro de 15 minutos fica adiado", async () => {
    const clock = { now: t0 };
    const { deps, sent } = makeDeps(clock);
    const first = await newLead("5527911110021", t0);
    await escalate(deps, "5527911110021", first.id, "pre_filtro");
    await runAlerts(deps, await dueTasks(env.DB, t0, 50));
    sent.length = 0;

    clock.now = at(5 * MIN);
    const second = await newLead("5527911110022", clock.now);
    await escalate(deps, "5527911110022", second.id, "pre_filtro");
    sent.length = 0;
    await runAlerts(deps, (await dueTasks(env.DB, clock.now, 50)).filter((t) => t.kind === "alert"));

    expect(sent).toEqual([]);
    const pending = await dueTasks(env.DB, at(15 * MIN), 50);
    expect(pending.some((t) => t.kind === "alert" && t.waId === "5527911110022")).toBe(true);
  });

  it("reavisa uma vez se ninguém respondeu em 120 minutos", async () => {
    const clock = { now: t0 };
    const { deps, sent } = makeDeps(clock);
    const conv = await newLead("5527911110031", t0);
    await escalate(deps, "5527911110031", conv.id, "pre_filtro");
    await runAlerts(deps, await dueTasks(env.DB, t0, 50));
    sent.length = 0;

    clock.now = at(120 * MIN);
    await runAlerts(deps, await dueTasks(env.DB, clock.now, 50));
    expect(sent.filter((s) => s.kind === "template")).toHaveLength(2);

    sent.length = 0;
    clock.now = at(240 * MIN);
    await runAlerts(deps, await dueTasks(env.DB, clock.now, 50));
    expect(sent).toEqual([]);
  });

  it("não reavisa se o professor já respondeu", async () => {
    const clock = { now: t0 };
    const { deps, sent } = makeDeps(clock);
    const conv = await newLead("5527911110041", t0);
    await escalate(deps, "5527911110041", conv.id, "pre_filtro");
    await runAlerts(deps, await dueTasks(env.DB, t0, 50));
    await onEcho(deps, "5527911110041", "wamid.echo3", "respondi", at(30 * MIN));
    sent.length = 0;

    clock.now = at(120 * MIN);
    await runAlerts(deps, await dueTasks(env.DB, clock.now, 50));
    expect(sent).toEqual([]);
  });
});

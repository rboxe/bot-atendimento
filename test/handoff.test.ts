import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { COPY } from "../src/copy";
import { escalate, onEcho, runAlerts } from "../src/handoff/handoff";
import { currentConversation } from "../src/store/conversations";
import { activePause } from "../src/store/handoffs";
import { upsertContact } from "../src/store/contacts";
import { dueTasks, scheduleTask } from "../src/store/tasks";
import { clearDb, makeDeps } from "./helpers/deps";

const MIN = 60_000;
const HOUR = 60 * MIN;
const t0 = new Date("2026-11-23T15:00:00Z");
const at = (ms: number) => new Date(t0.getTime() + ms);

async function newLead(waId: string, now: Date) {
  await upsertContact(env.DB, waId, now);
  return currentConversation(env.DB, waId, now);
}

beforeEach(clearDb);

describe("escalate", () => {
  it("avisa o lead, agenda um aviso e não pausa o bot", async () => {
    const clock = { now: t0 };
    const { deps, sent } = makeDeps(clock);
    const conv = await newLead("5527911110001", t0);
    await escalate(deps, "5527911110001", conv.id, "pre_filtro");

    expect(sent).toEqual([{ kind: "text", to: "5527911110001", body: COPY.escalate }]);
    expect(await activePause(env.DB, "5527911110001", at(1))).toBeNull();
    const tasks = await dueTasks(env.DB, at(1), 10);
    expect(tasks.map((t) => t.kind)).toEqual(["alert"]);
  });

  it("com escalação aberta, não repete a mensagem nem agenda outro aviso", async () => {
    const { deps, sent } = makeDeps({ now: t0 });
    const conv = await newLead("5527911110005", t0);
    await escalate(deps, "5527911110005", conv.id, "pre_filtro");
    await escalate(deps, "5527911110005", conv.id, "pre_filtro");
    expect(sent).toHaveLength(1);
    expect(await dueTasks(env.DB, at(1), 10)).toHaveLength(1);
  });

  it("usa a mensagem do lead quando informada", async () => {
    const { deps, sent } = makeDeps({ now: t0 });
    const conv = await newLead("5527911110002", t0);
    await escalate(deps, "5527911110002", conv.id, "valor_fora_da_base", COPY.priceCheckEscalate);
    expect(sent[0]?.body).toBe(COPY.priceCheckEscalate);
  });
});

describe("onEcho", () => {
  it("pausa 2 h a partir do eco e cancela avisos pendentes", async () => {
    const { deps } = makeDeps({ now: t0 });
    const conv = await newLead("5527911110003", t0);
    await escalate(deps, "5527911110003", conv.id, "pre_filtro");
    await scheduleTask(env.DB, { kind: "realert", waId: "5527911110003", dueAt: at(2 * HOUR), payload: {} });

    await onEcho(deps, "5527911110003", "wamid.echo1", "oi, sou o professor", at(HOUR));

    expect((await activePause(env.DB, "5527911110003", at(2 * HOUR)))?.getTime()).toBe(at(3 * HOUR).getTime());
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
  it("cada escalação gera um aviso por professor com contato e assunto", async () => {
    const clock = { now: t0 };
    const { deps, sent } = makeDeps(clock);
    const a = await newLead("5527911110011", t0);
    await escalate(deps, "5527911110011", a.id, "ia: Lead pergunta sobre aula particular", undefined, "Lead pergunta sobre aula particular");
    const b = await newLead("5527911110012", t0);
    await escalate(deps, "5527911110012", b.id, "cancelamento", undefined, 'Pedido de cancelamento: "quero cancelar"');
    sent.length = 0;

    await runAlerts(deps, await dueTasks(env.DB, t0, 50));

    const templates = sent.filter((s) => s.kind === "template");
    expect(templates).toHaveLength(4);
    expect(templates.every((s) => s.body === "aviso_professor")).toBe(true);
    expect(templates.filter((s) => s.to === "5527933330001").map((s) => s.params)).toEqual([
      ["+55 27 91111-0011", "Lead pergunta sobre aula particular"],
      ["+55 27 91111-0012", 'Pedido de cancelamento: "quero cancelar"'],
    ]);
  });

  it("não avisa se o professor já respondeu antes do aviso sair", async () => {
    const { deps, sent } = makeDeps({ now: t0 });
    const conv = await newLead("5527911110021", t0);
    await escalate(deps, "5527911110021", conv.id, "cancelamento", undefined, "Pedido de cancelamento");
    await onEcho(deps, "5527911110021", "wamid.echo9", "já te respondo", t0);
    sent.length = 0;
    await runAlerts(deps, await dueTasks(env.DB, at(1), 50));
    expect(sent).toEqual([]);
  });

  it("reavisa uma vez, com o mesmo contato e assunto, se ninguém respondeu em 120 minutos", async () => {
    const clock = { now: t0 };
    const { deps, sent } = makeDeps(clock);
    const conv = await newLead("5527911110031", t0);
    await escalate(deps, "5527911110031", conv.id, "cancelamento", undefined, "Pedido de cancelamento");
    await runAlerts(deps, await dueTasks(env.DB, t0, 50));
    sent.length = 0;

    clock.now = at(120 * MIN);
    await runAlerts(deps, await dueTasks(env.DB, clock.now, 50));
    expect(sent.filter((s) => s.kind === "template").map((s) => s.params)).toEqual([
      ["+55 27 91111-0031", "Pedido de cancelamento"],
      ["+55 27 91111-0031", "Pedido de cancelamento"],
    ]);

    sent.length = 0;
    clock.now = at(240 * MIN);
    await runAlerts(deps, await dueTasks(env.DB, clock.now, 50));
    expect(sent).toEqual([]);
  });

  it("não reavisa se o professor já respondeu", async () => {
    const clock = { now: t0 };
    const { deps, sent } = makeDeps(clock);
    const conv = await newLead("5527911110041", t0);
    await escalate(deps, "5527911110041", conv.id, "cancelamento", undefined, "Pedido de cancelamento");
    await runAlerts(deps, await dueTasks(env.DB, t0, 50));
    await onEcho(deps, "5527911110041", "wamid.echo3", "respondi", at(30 * MIN));
    sent.length = 0;

    clock.now = at(120 * MIN);
    await runAlerts(deps, await dueTasks(env.DB, clock.now, 50));
    expect(sent).toEqual([]);
  });
});

import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import type { ContactSession } from "../src/session/contact-session";
import type { InboundMessage } from "../src/types";
import type { BotEvent } from "../src/webhook/parse";

let seq = 0;
const inbound = (waId: string, text: string): Extract<BotEvent, { kind: "inbound" }> => ({
  kind: "inbound",
  msg: { waId, wamid: `wamid.cs${++seq}`, ycloudId: `in_${seq}`, type: "text", text, at: new Date() },
});

function setup(waId: string) {
  const stub = env.CONTACT_SESSION.get(env.CONTACT_SESSION.idFromName(waId));
  const turns: InboundMessage[][] = [];
  const echoes: BotEvent[] = [];
  const typing: string[] = [];

  const install = () =>
    runInDurableObject(stub, (instance: ContactSession) => {
      instance.turnRunner = async (_waId, msgs) => void turns.push(msgs);
      instance.echoRunner = async (event) => void echoes.push(event);
      instance.typingRunner = async (msg) => void typing.push(msg.wamid);
    });

  return { stub, turns, echoes, typing, install };
}

describe("ContactSession", () => {
  it("junta mensagens em rajada num único turno", async () => {
    const s = setup("5527922220001");
    await s.install();
    await s.stub.receive(inbound("5527922220001", "oi"));
    await s.stub.receive(inbound("5527922220001", "boa tarde"));
    await s.stub.receive(inbound("5527922220001", "quanto custa?"));
    expect(await runDurableObjectAlarm(s.stub)).toBe(true);
    expect(s.turns).toHaveLength(1);
    expect(s.turns[0]?.map((m) => m.text)).toEqual(["oi", "boa tarde", "quanto custa?"]);
  });

  it("mostra digitando uma vez por rajada", async () => {
    const s = setup("5527922220002");
    await s.install();
    await s.stub.receive(inbound("5527922220002", "oi"));
    await s.stub.receive(inbound("5527922220002", "tudo bem?"));
    expect(s.typing).toHaveLength(1);
  });

  it("mensagem que chega durante um turno vai para o turno seguinte, nunca em paralelo", async () => {
    const waId = "5527922220003";
    const stub = env.CONTACT_SESSION.get(env.CONTACT_SESSION.idFromName(waId));
    await runInDurableObject(stub, (instance: ContactSession) => {
      const turns: string[][] = [];
      let active = 0;
      let maxActive = 0;
      instance.typingRunner = async () => {};
      instance.turnRunner = async (_waId, msgs) => {
        active++;
        maxActive = Math.max(maxActive, active);
        turns.push(msgs.map((m) => m.text ?? ""));
        // Simula a mensagem do lead chegando enquanto o turno ainda está rodando.
        if (turns.length === 1) await instance.receive(inbound(waId, "segunda?"));
        active--;
      };
      (globalThis as { __turns?: string[][]; __max?: () => number }).__turns = turns;
      (globalThis as { __max?: () => number }).__max = () => maxActive;
    });

    await stub.receive(inbound(waId, "primeira?"));
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    expect(await runDurableObjectAlarm(stub)).toBe(true);

    const result = await runInDurableObject(stub, () => {
      const g = globalThis as { __turns?: string[][]; __max?: () => number };
      return { turns: g.__turns, max: g.__max?.() };
    });
    expect(result.turns).toEqual([["primeira?"], ["segunda?"]]);
    expect(result.max).toBe(1);
  });

  it("eco do professor é tratado na hora, sem esperar alarm", async () => {
    const s = setup("5527922220004");
    await s.install();
    await s.stub.receive({ kind: "echo", waId: "5527922220004", wamid: "wamid.echo", text: "já te respondo", at: new Date() });
    expect(s.echoes).toHaveLength(1);
    expect(await runDurableObjectAlarm(s.stub)).toBe(false);
  });

});

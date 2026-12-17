import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { handleWebhook } from "../src/webhook/handler";
import { parseEvent, type BotEvent } from "../src/webhook/parse";
import { echoEvent, historyEvent, inboundEvent, signYCloud } from "./helpers/ycloud";

const SECRET = "whsec_teste";
const NOW = new Date("2026-11-23T15:00:30Z");

function testEnv(overrides: Partial<Record<keyof Env, string>> = {}): Env {
  return { ...env, YCLOUD_WEBHOOK_SECRET: SECRET, ALLOWED_NUMBERS: "", ...overrides } as Env;
}

async function post(payload: unknown, e: Env, opts: { badSignature?: boolean } = {}) {
  const body = JSON.stringify(payload);
  const signature = opts.badSignature ? `t=${Math.floor(NOW.getTime() / 1000)},s=${"0".repeat(64)}` : await signYCloud(SECRET, body, Math.floor(NOW.getTime() / 1000));
  const request = new Request("https://x/webhook/ycloud", { method: "POST", body, headers: { "YCloud-Signature": signature } });
  const dispatched: BotEvent[] = [];
  const ctx = createExecutionContext();
  const response = await handleWebhook(request, e, ctx, { now: () => NOW, dispatch: async (event) => void dispatched.push(event) });
  await waitOnExecutionContext(ctx);
  return { response, dispatched };
}

const countEvents = async (key: string) =>
  (await env.DB.prepare("SELECT COUNT(*) AS n FROM events_raw WHERE event_key = ?").bind(key).first<{ n: number }>())?.n;

describe("handleWebhook", () => {
  it("recusa assinatura inválida sem gravar nada", async () => {
    const { response, dispatched } = await post(inboundEvent("evt_bad", "+5527911110001", "oi"), testEnv(), { badSignature: true });
    expect(response.status).toBe(401);
    expect(await countEvents("evt_bad")).toBe(0);
    expect(dispatched).toHaveLength(0);
  });

  it("grava e encaminha mensagem recebida válida", async () => {
    const { response, dispatched } = await post(inboundEvent("evt_in1", "+5527911110002", "Quanto custa?"), testEnv());
    expect(response.status).toBe(200);
    expect(await countEvents("evt_in1")).toBe(1);
    expect(dispatched).toHaveLength(1);
    expect(dispatched[0]).toMatchObject({ kind: "inbound", msg: { waId: "5527911110002", text: "Quanto custa?", ycloudId: "in_evt_in1" } });
  });

  it("evento repetido responde 200 mas encaminha uma vez só", async () => {
    const payload = inboundEvent("evt_dup", "+5527911110003", "oi");
    const first = await post(payload, testEnv());
    const second = await post(payload, testEnv());
    expect(first.response.status).toBe(200);
    expect(second.response.status).toBe(200);
    expect(first.dispatched.length + second.dispatched.length).toBe(1);
  });

  it("tipo desconhecido responde 200 e não encaminha", async () => {
    const { response, dispatched } = await post({ id: "evt_unk", type: "whatsapp.outra.coisa", apiVersion: "v2" }, testEnv());
    expect(response.status).toBe(200);
    expect(dispatched).toHaveLength(0);
  });

  it("contato fora de ALLOWED_NUMBERS é gravado mas não encaminhado", async () => {
    const e = testEnv({ ALLOWED_NUMBERS: "+5527998833460" });
    const inbound = await post(inboundEvent("evt_out1", "+5527911110004", "oi"), e);
    const echo = await post(echoEvent("evt_out2", "+5527911110004", "resposta do professor"), e);
    expect(inbound.response.status).toBe(200);
    expect(echo.response.status).toBe(200);
    expect(await countEvents("evt_out1")).toBe(1);
    expect(inbound.dispatched.length + echo.dispatched.length).toBe(0);
  });

  it("contato da lista é encaminhado", async () => {
    const { dispatched } = await post(inboundEvent("evt_ok", "+5527998833460", "oi"), testEnv({ ALLOWED_NUMBERS: "+5527998833460" }));
    expect(dispatched).toHaveLength(1);
  });

  it("eco do professor é encaminhado com o número do contato", async () => {
    const { dispatched } = await post(echoEvent("evt_echo", "+5527911110005", "já te respondo"), testEnv());
    expect(dispatched[0]).toMatchObject({ kind: "echo", waId: "5527911110005", text: "já te respondo" });
  });

  it("mensagem vinda de um professor não vai para o bot", async () => {
    const { response, dispatched } = await post(inboundEvent("evt_prof", "+5511966182882", "ok, vou responder"), testEnv({ PROFESSOR_NUMBERS: "+5511966182882" }));
    expect(response.status).toBe(200);
    expect(dispatched).toHaveLength(0);
  });

  it("evento de outro número de empresa é ignorado", async () => {
    const { response, dispatched } = await post(inboundEvent("evt_outro_ct", "+5527911110010", "oi"), testEnv({ BUSINESS_PHONE: "+5527999999999" }));
    expect(response.status).toBe(200);
    expect(dispatched).toHaveLength(0);
  });

  it("histórico vai para history_import sem encaminhar", async () => {
    const { dispatched } = await post(historyEvent("evt_hist", "+5527911110006"), testEnv());
    expect(dispatched).toHaveLength(0);
    const row = await env.DB.prepare("SELECT wa_id, direction FROM history_import WHERE wa_id = ?").bind("5527911110006").first();
    expect(row).toEqual({ wa_id: "5527911110006", direction: "in" });
  });
});

describe("parseEvent", () => {
  it("resposta de botão vira texto com o título", () => {
    const event = inboundEvent("evt_btn", "+5527911110007", "");
    const payload = {
      ...event,
      whatsappInboundMessage: { ...event.whatsappInboundMessage, type: "interactive", text: undefined, interactive: { type: "button_reply", button_reply: { id: "b1", title: "Quero agendar" } } },
    };
    expect(parseEvent(payload)).toMatchObject({ kind: "inbound", msg: { type: "text", text: "Quero agendar" } });
  });

  it("áudio mantém o tipo", () => {
    const event = inboundEvent("evt_aud", "+5527911110008", "");
    const payload = { ...event, whatsappInboundMessage: { ...event.whatsappInboundMessage, type: "audio", text: undefined, audio: { id: "m1" } } };
    expect(parseEvent(payload)).toMatchObject({ kind: "inbound", msg: { type: "audio" } });
  });

  it("status de envio é reconhecido", () => {
    const payload = { id: "evt_st", type: "whatsapp.message.updated", whatsappMessage: { wamid: "wamid.X", status: "delivered", to: "+5527911110009" } };
    expect(parseEvent(payload)).toEqual({ kind: "status", wamid: "wamid.X", status: "delivered" });
  });
});

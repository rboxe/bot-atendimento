import { runDurableObjectAlarm } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { COPY } from "../../src/copy";
import { echoEvent, inboundEvent, signYCloud } from "../helpers/ycloud";
import { network } from "./network";

interface YCloudSend {
  to: string;
  type: string;
  text?: { body: string };
}

let ycloudSends: YCloudSend[];
let anthropicCalls: number;

beforeEach(() => {
  ycloudSends = [];
  anthropicCalls = 0;
  network.use(
    http.post("https://api.anthropic.com/v1/messages", () => {
      anthropicCalls++;
      return HttpResponse.json({
        id: "msg_e2e",
        type: "message",
        role: "assistant",
        model: "claude-haiku-5-5",
        content: [
          {
            type: "text",
            text: JSON.stringify({ reply: "O plano 2x por semana custa R$ 219,90.", intent: "preco", stage: "interessado", escalate: false, escalate_reason: "", confidence: 0.95 }),
          },
        ],
        stop_reason: "end_turn",
        stop_sequence: null,
        usage: { input_tokens: 1200, output_tokens: 40, cache_read_input_tokens: 1000, cache_creation_input_tokens: 0 },
      });
    }),
    http.post("https://api.ycloud.com/v2/whatsapp/messages/sendDirectly", async ({ request }) => {
      ycloudSends.push((await request.json()) as YCloudSend);
      return HttpResponse.json({ id: `ycl_${ycloudSends.length}`, wamid: `wamid.e2e${ycloudSends.length}`, status: "accepted" });
    }),
    http.post("https://api.ycloud.com/v2/whatsapp/inboundMessages/:id/typing", () => HttpResponse.json({ success: true })),
  );
});

async function webhook(payload: unknown): Promise<void> {
  const body = JSON.stringify(payload);
  const signature = await signYCloud("whsec_e2e", body, Math.floor(Date.now() / 1000));
  const response = await exports.default.fetch("https://x/webhook/ycloud", { method: "POST", body, headers: { "YCloud-Signature": signature } });
  expect(response.status).toBe(200);
  await response.text();
}

/** Dispara o alarm do contato assim que ele estiver agendado. */
async function runTurnNow(waId: string): Promise<void> {
  const stub = env.CONTACT_SESSION.get(env.CONTACT_SESSION.idFromName(waId));
  for (let i = 0; i < 100; i++) {
    if (await runDurableObjectAlarm(stub)) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`alarm de ${waId} nunca foi agendado`);
}

const texts = () => ycloudSends.filter((s) => s.type === "text").map((s) => s.text?.body ?? "");

describe("ponta a ponta", () => {
  it("rajada 'oi' + 'quanto custa?' vira uma única resposta com o preço da base", async () => {
    await webhook(inboundEvent("e2e_1a", "+5527944440001", "oi"));
    await webhook(inboundEvent("e2e_1b", "+5527944440001", "quanto custa?"));
    await runTurnNow("5527944440001");

    expect(anthropicCalls).toBe(1);
    expect(texts()).toHaveLength(2);
    expect(texts()[1]).toContain("R$ 219,90");
    expect(texts()[0]).toContain("assistente virtual");
    expect(ycloudSends[0]?.to).toBe("+5527944440001");
  });

  it("depois do eco do professor, o bot não responde a próxima mensagem", async () => {
    await webhook(echoEvent("e2e_2a", "+5527944440002", "Oi, aqui é o professor", new Date().toISOString()));
    await webhook(inboundEvent("e2e_2b", "+5527944440002", "quanto custa?"));
    await runTurnNow("5527944440002");

    expect(anthropicCalls).toBe(0);
    expect(texts()).toEqual([]);
  });

  it("'quero cancelar' manda a mensagem de escalonamento e agenda o aviso", async () => {
    await webhook(inboundEvent("e2e_3", "+5527944440003", "quero cancelar meu plano"));
    await runTurnNow("5527944440003");

    expect(texts()).toEqual([expect.stringContaining("assistente virtual"), COPY.escalate]);
    const task = await env.DB.prepare("SELECT kind FROM tasks WHERE wa_id = ? AND kind = 'alert'").bind("5527944440003").first<{ kind: string }>();
    expect(task?.kind).toBe("alert");
  });
});

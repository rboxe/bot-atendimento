import { describe, expect, it } from "vitest";
import { createOutbox } from "../src/whatsapp/outbox";
import { createYCloudClient } from "../src/whatsapp/ycloud";

interface Call {
  url: string;
  init: RequestInit;
}

function fakeFetch(calls: Call[]): typeof fetch {
  return (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return Response.json({ id: "ycl_1", wamid: "wamid.OUT", status: "accepted" });
  }) as typeof fetch;
}

const client = (calls: Call[]) => createYCloudClient("api-key-teste", "+5527900000000", fakeFetch(calls));

describe("createOutbox", () => {
  it("em shadow não chama a YCloud", async () => {
    const calls: Call[] = [];
    const outbox = createOutbox("shadow", client(calls));
    const result = await outbox.sendText("5527911112222", "oi");
    expect(calls).toHaveLength(0);
    expect(result.sent).toBe(false);
    expect(result.wamid).toMatch(/^shadow-/);
  });

  it("em off não chama a YCloud nem para digitando", async () => {
    const calls: Call[] = [];
    const outbox = createOutbox("off", client(calls));
    await outbox.sendText("5527911112222", "oi");
    await outbox.typing("ycl_in_1");
    expect(calls).toHaveLength(0);
  });

  it("em live envia texto pelo sendDirectly com a chave da API", async () => {
    const calls: Call[] = [];
    const outbox = createOutbox("live", client(calls));
    const result = await outbox.sendText("5527911112222", "oi");
    expect(result).toEqual({ wamid: "wamid.OUT", sent: true });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("https://api.ycloud.com/v2/whatsapp/messages/sendDirectly");
    expect(new Headers(calls[0]?.init.headers).get("X-API-Key")).toBe("api-key-teste");
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({
      from: "+5527900000000",
      to: "+5527911112222",
      type: "text",
      text: { body: "oi" },
    });
  });

  it("em live envia template com parâmetros em pt_BR", async () => {
    const calls: Call[] = [];
    await createOutbox("live", client(calls)).sendTemplate("5527911112222", "aviso_professor", ["3"]);
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({
      from: "+5527900000000",
      to: "+5527911112222",
      type: "template",
      template: {
        name: "aviso_professor",
        language: { code: "pt_BR" },
        components: [{ type: "body", parameters: [{ type: "text", text: "3" }] }],
      },
    });
  });

  it("em live mostra digitando pelo id da mensagem recebida", async () => {
    const calls: Call[] = [];
    await createOutbox("live", client(calls)).typing("ycl_in_1");
    expect(calls[0]?.url).toBe("https://api.ycloud.com/v2/whatsapp/inboundMessages/ycl_in_1/typing");
    expect(calls[0]?.init.method).toBe("POST");
  });

  it("erro da YCloud vira exceção com o status", async () => {
    const failing = (async () => new Response("bad", { status: 400 })) as typeof fetch;
    const outbox = createOutbox("live", createYCloudClient("k", "+5527900000000", failing));
    await expect(outbox.sendText("5527911112222", "oi")).rejects.toThrow(/400/);
  });
});

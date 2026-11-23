/** Header YCloud-Signature calculado de forma independente do código de produção. */
export async function signYCloud(secret: string, body: string, timestampSec: number): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, encoder.encode(`${timestampSec}.${body}`));
  const hex = [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `t=${timestampSec},s=${hex}`;
}

export const inboundEvent = (id: string, from: string, text: string, wamid = `wamid.${id}`) => ({
  id,
  type: "whatsapp.inbound_message.received",
  apiVersion: "v2",
  createTime: "2026-11-23T15:00:00.000Z",
  whatsappInboundMessage: {
    id: `in_${id}`,
    wamid,
    wabaId: "waba_1",
    from,
    customerProfile: { name: "Lead Teste" },
    to: "+5527900000000",
    sendTime: "2026-11-23T15:00:00.000Z",
    type: "text",
    text: { body: text } as { body: string } | undefined,
  },
});

export const echoEvent = (id: string, to: string, text: string) => ({
  id,
  type: "whatsapp.smb.message.echoes",
  apiVersion: "v2",
  createTime: "2026-11-23T15:01:00.000Z",
  whatsappMessage: {
    id: `out_${id}`,
    wamid: `wamid.${id}`,
    from: "+5527900000000",
    to,
    type: "text",
    text: { body: text },
    status: "sent",
    sendTime: "2026-11-23T15:01:00.000Z",
  },
});

export const historyEvent = (id: string, from: string) => ({
  id,
  type: "whatsapp.smb.history",
  apiVersion: "v2",
  createTime: "2026-11-23T15:02:00.000Z",
  phase: 1,
  progress: 40,
  whatsappInboundMessage: {
    id: `in_${id}`,
    wamid: `wamid.${id}`,
    from,
    to: "+5527900000000",
    sendTime: "2026-05-10T10:00:00.000Z",
    type: "text",
    text: { body: "mensagem antiga" },
  },
});

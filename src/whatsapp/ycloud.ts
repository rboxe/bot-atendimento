const BASE_URL = "https://api.ycloud.com/v2";

export interface WhatsAppClient {
  sendText(to: string, text: string): Promise<{ wamid: string }>;
  sendTemplate(to: string, name: string, params: string[]): Promise<{ wamid: string }>;
  /** Mostra "digitando" e marca como lida. `inboundMessageId` é o id YCloud da mensagem recebida. */
  typing(inboundMessageId: string): Promise<void>;
}

/** Cliente da API da YCloud. Números aceitos com ou sem `+`; enviados em E.164. */
export function createYCloudClient(apiKey: string, from: string, fetchFn: typeof fetch = fetch): WhatsAppClient {
  const sender = toE164(from);

  async function post(path: string, body?: unknown): Promise<Record<string, unknown>> {
    const response = await fetchFn(`${BASE_URL}${path}`, {
      method: "POST",
      headers: { "X-API-Key": apiKey, "Content-Type": "application/json", Accept: "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`YCloud ${path} respondeu ${response.status}: ${text.slice(0, 300)}`);
    return text ? (JSON.parse(text) as Record<string, unknown>) : {};
  }

  async function send(body: Record<string, unknown>): Promise<{ wamid: string }> {
    const result = await post("/whatsapp/messages/sendDirectly", { from: sender, ...body });
    return { wamid: String(result.wamid ?? result.id ?? "") };
  }

  return {
    sendText: (to, text) => send({ to: toE164(to), type: "text", text: { body: text } }),
    sendTemplate: (to, name, params) =>
      send({
        to: toE164(to),
        type: "template",
        template: {
          name,
          language: { code: "pt_BR" },
          components: [{ type: "body", parameters: params.map((text) => ({ type: "text", text })) }],
        },
      }),
    typing: async (inboundMessageId) => {
      await post(`/whatsapp/inboundMessages/${encodeURIComponent(inboundMessageId)}/typing`);
    },
  };
}

function toE164(phone: string): string {
  return `+${phone.replace(/\D/g, "")}`;
}

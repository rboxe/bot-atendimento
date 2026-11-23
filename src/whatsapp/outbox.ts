import type { BotMode } from "../config/config";
import type { WhatsAppClient } from "./ycloud";

export interface SendResult {
  wamid: string;
  /** false em `shadow` e `off`: nada saiu para o WhatsApp. */
  sent: boolean;
}

export interface Outbox {
  sendText(to: string, text: string): Promise<SendResult>;
  sendTemplate(to: string, name: string, params: string[]): Promise<SendResult>;
  typing(inboundMessageId: string): Promise<void>;
}

/** Aplica o BOT_MODE: só `live` fala com a YCloud. */
export function createOutbox(mode: BotMode, wa: WhatsAppClient): Outbox {
  if (mode !== "live") {
    const notSent = async (): Promise<SendResult> => ({ wamid: `shadow-${crypto.randomUUID()}`, sent: false });
    return { sendText: notSent, sendTemplate: notSent, typing: async () => {} };
  }
  return {
    sendText: async (to, text) => ({ ...(await wa.sendText(to, text)), sent: true }),
    sendTemplate: async (to, name, params) => ({ ...(await wa.sendTemplate(to, name, params)), sent: true }),
    typing: (id) => wa.typing(id),
  };
}

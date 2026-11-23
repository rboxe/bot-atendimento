import { DurableObject } from "cloudflare:workers";
import { loadConfig } from "../config/config";
import { buildDeps } from "../deps";
import { onEcho } from "../handoff/handoff";
import { handleTurn } from "./turn";
import type { InboundMessage } from "../types";
import type { BotEvent } from "../webhook/parse";
import { debounceMs } from "./debounce";

export type TurnRunner = (waId: string, msgs: InboundMessage[]) => Promise<void>;
export type EchoRunner = (event: Extract<BotEvent, { kind: "echo" }>) => Promise<void>;
export type TypingRunner = (msg: InboundMessage) => Promise<void>;

const BUFFER_KEY = "buffer";
const RUNNING_KEY = "running";
const WA_ID_KEY = "waId";

/**
 * Uma instância por contato. Junta mensagens em rajada (alarm) e processa um turno por vez.
 * Os runners chamam a lógica real; os testes podem substituí-los.
 */
export class ContactSession extends DurableObject<Env> {
  turnRunner: TurnRunner = async (waId, msgs) => {
    await handleTurn(buildDeps(this.env), waId, msgs);
  };
  echoRunner: EchoRunner = (event) => onEcho(buildDeps(this.env), event.waId, event.wamid, event.text, event.at);
  typingRunner: TypingRunner = (msg) => buildDeps(this.env).outbox.typing(msg.ycloudId ?? msg.wamid);

  async receive(event: Extract<BotEvent, { kind: "inbound" | "echo" }>): Promise<void> {
    if (event.kind === "echo") {
      await this.echoRunner(event);
      return;
    }

    const storage = this.ctx.storage;
    const buffer = (await storage.get<InboundMessage[]>(BUFFER_KEY)) ?? [];
    const running = (await storage.get<boolean>(RUNNING_KEY)) ?? false;
    buffer.push(event.msg);
    await storage.put(BUFFER_KEY, buffer);
    await storage.put(WA_ID_KEY, event.msg.waId);

    if (running) return; // o fim do turno atual agenda o próximo

    if (buffer.length === 1) {
      this.typingRunner(event.msg).catch((error) => console.warn("falha ao mostrar digitando", error));
    }
    const config = loadConfig(this.env);
    await storage.setAlarm(Date.now() + debounceMs(event.msg.text ?? "", config.debounceMinMs, config.debounceMaxMs));
  }

  async alarm(): Promise<void> {
    const storage = this.ctx.storage;
    const buffer = (await storage.get<InboundMessage[]>(BUFFER_KEY)) ?? [];
    const waId = await storage.get<string>(WA_ID_KEY);
    if (buffer.length === 0 || !waId) return;

    await storage.put(BUFFER_KEY, []);
    await storage.put(RUNNING_KEY, true);
    try {
      await this.turnRunner(waId, buffer);
    } finally {
      await storage.put(RUNNING_KEY, false);
      const pending = (await storage.get<InboundMessage[]>(BUFFER_KEY)) ?? [];
      if (pending.length > 0) {
        await storage.setAlarm(Date.now() + loadConfig(this.env).debounceMinMs);
      }
    }
  }
}

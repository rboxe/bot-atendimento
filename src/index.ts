import { DurableObject } from "cloudflare:workers";
import { handleWebhook } from "./webhook/handler";
import type { BotEvent } from "./webhook/parse";

/** Uma instância por contato. Junta mensagens e processa um turno por vez (Tarefa 10). */
export class ContactSession extends DurableObject<Env> {
  async receive(_event: Extract<BotEvent, { kind: "inbound" | "echo" }>): Promise<void> {
    // Implementado na Tarefa 10.
  }
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health") {
      return new Response("ok");
    }
    if (request.method === "POST" && url.pathname === "/webhook/ycloud") {
      return handleWebhook(request, env, ctx, {
        now: () => new Date(),
        dispatch: async (event) => {
          const waId = event.kind === "inbound" ? event.msg.waId : event.waId;
          await env.CONTACT_SESSION.get(env.CONTACT_SESSION.idFromName(waId)).receive(event);
        },
      });
    }
    return new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;

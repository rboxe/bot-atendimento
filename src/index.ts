import { DurableObject } from "cloudflare:workers";

/** Uma instância por contato. Junta mensagens e processa um turno por vez (Tarefa 10). */
export class ContactSession extends DurableObject<Env> {}

export default {
  async fetch(request): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health") {
      return new Response("ok");
    }
    return new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;

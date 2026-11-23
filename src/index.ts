import { runCron } from "./cron/run";
import { buildDeps } from "./deps";
import { handleWebhook } from "./webhook/handler";

export { ContactSession } from "./session/contact-session";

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

  async scheduled(_controller, env, ctx): Promise<void> {
    ctx.waitUntil(runCron(buildDeps(env)));
  },
} satisfies ExportedHandler<Env>;

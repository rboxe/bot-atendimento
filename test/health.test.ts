import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

describe("rotas básicas", () => {
  it("GET /health responde 200 com corpo ok", async () => {
    const response = await exports.default.fetch("https://x/health");
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("ok");
  });

  it("rota desconhecida responde 404", async () => {
    const response = await exports.default.fetch("https://x/qualquer");
    expect(response.status).toBe(404);
    await response.text();
  });
});

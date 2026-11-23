import { describe, expect, it } from "vitest";
import { verifySignature } from "../src/webhook/signature";
import { signYCloud } from "./helpers/ycloud";

const secret = "s3cret";
const body = '{"a":1}';
const now = new Date("2026-11-23T15:00:00Z");
const nowSec = Math.floor(now.getTime() / 1000);

const sign = (timestamp: number, payload: string) => signYCloud(secret, payload, timestamp);

describe("verifySignature", () => {
  it("aceita assinatura válida", async () => {
    expect(await verifySignature(await sign(nowSec, body), body, secret, now)).toBe(true);
  });

  it("recusa corpo alterado", async () => {
    expect(await verifySignature(await sign(nowSec, body), '{"a":2}', secret, now)).toBe(false);
  });

  it("recusa header ausente ou malformado", async () => {
    expect(await verifySignature(null, body, secret, now)).toBe(false);
    expect(await verifySignature("qualquer coisa", body, secret, now)).toBe(false);
  });

  it("recusa timestamp de 6 minutos atrás", async () => {
    expect(await verifySignature(await sign(nowSec - 6 * 60, body), body, secret, now)).toBe(false);
  });

  it("recusa assinatura feita com outro segredo", async () => {
    const header = (await sign(nowSec, body)).replace(/s=[0-9a-f]+/, `s=${"0".repeat(64)}`);
    expect(await verifySignature(header, body, secret, now)).toBe(false);
  });
});

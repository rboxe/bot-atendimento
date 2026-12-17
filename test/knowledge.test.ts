import { describe, expect, it } from "vitest";
import { loadKnowledge } from "../src/brain/knowledge";

describe("loadKnowledge", () => {
  it("carrega o texto da base com preços e o link de agendamento", () => {
    const base = loadKnowledge();
    expect(base.length).toBeGreaterThan(0);
    expect(base).toContain("R$ 219,90");
    expect(base).toContain("https://rboxe.com.br/agendar-vitoria");
    expect(base).not.toContain("BASE FICTÍCIA");
  });

  it("não tem espaços nem quebras de linha nas pontas", () => {
    const base = loadKnowledge();
    expect(base).toBe(base.trim());
  });
});

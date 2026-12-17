import { describe, expect, it } from "vitest";
import { findUnknownValues, formatWarnings } from "../src/brain/values";

const base = "Plano 2x: R$ 219,90. Aula avulsa: R$ 40,00. Semestral: R$ 1.147,86. Multa de 10%. Aulas às 07h e 18h.";

describe("findUnknownValues", () => {
  it("aceita valores que estão na base, mesmo escritos de outro jeito", () => {
    expect(findUnknownValues("Custa R$ 219,90; avulsa R$ 40; semestral R$ 1.147,86; multa 10 %; às 7h e 18:00.", base, "")).toEqual([]);
  });

  it("aponta preço, porcentagem e horário que não estão na base", () => {
    expect(findUnknownValues("Custa R$ 199,90 com 15% de desconto, às 05h.", base, "")).toEqual(["R$ 199,90", "15%", "05h"]);
  });

  it("libera valores que o próprio lead escreveu", () => {
    expect(findUnknownValues("Não temos turma às 5h.", base, "Vocês abrem às 5h?")).toEqual([]);
  });

  it("resposta sem valores passa", () => {
    expect(findUnknownValues("Pode sim, o CT empresta luvas.", base, "")).toEqual([]);
  });
});

describe("formatWarnings", () => {
  it("resposta dentro das regras não gera aviso", () => {
    expect(formatWarnings("Nossos planos 🥊\n\n• *2x*: R$ 219,90\n\nQuer agendar?")).toEqual([]);
  });

  it("aponta tamanho, perguntas, Markdown e emojis", () => {
    const longa = `${Array.from({ length: 91 }, () => "palavra").join(" ")} **x** 👋 🥊 💪 Tudo bem? Quer agendar?`;
    expect(formatWarnings(longa)).toEqual([
      expect.stringMatching(/palavras \(máximo 90\)/),
      "2 perguntas (máximo 1)",
      "Markdown que o WhatsApp não formata",
      "3 emojis (máximo 2)",
    ]);
  });
  it("aponta o nome do CT fora do padrão", () => {
    expect(formatWarnings("Bem-vindo à RBoxe!")).toEqual(["nome fora do padrão (use CT R-BOXE)"]);
    expect(formatWarnings("Bem-vindo ao CT R-BOXE!")).toEqual([]);
  });
});

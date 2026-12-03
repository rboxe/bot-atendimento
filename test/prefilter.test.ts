import { describe, expect, it } from "vitest";
import { prefilter } from "../src/brain/prefilter";
import { COPY } from "../src/copy";
import type { InboundMessage, InboundType } from "../src/types";

const msg = (text: string | undefined, type: InboundType = "text"): InboundMessage => ({
  waId: "5527900000001",
  wamid: "wamid.X",
  type,
  text,
  at: new Date("2026-11-23T12:00:00Z"),
});

describe("prefilter: escalonamento", () => {
  it.each([
    "Quero cancelar meu plano",
    "tô com uma lesão no ombro",
    "lesao",
    "quero falar com um atendente",
    "Posso falar com um professor?",
    "estou com dor no joelho",
    "fiquei sabendo da cobrança errada",
    "vou no Procon",
  ])("escala %s", (text) => {
    expect(prefilter(msg(text)).action).toBe("escalate");
  });

  it("áudio escala com motivo media", () => {
    expect(prefilter(msg(undefined, "audio"))).toEqual({ action: "escalate", reason: "media" });
  });

  it.each(["image", "video", "document"] as const)("%s escala com motivo media", (type) => {
    expect(prefilter(msg(undefined, type))).toEqual({ action: "escalate", reason: "media" });
  });
});

describe("prefilter: opt-out", () => {
  it.each(["PARAR", "parar.", "Sair", "não quero mais receber", "pare de me mandar mensagem"])("%s é opt-out", (text) => {
    expect(prefilter(msg(text))).toEqual({ action: "optout" });
  });
});

describe("prefilter: segue para a IA", () => {
  it.each([
    "Quanto custa?",
    "posso sair mais cedo da aula?",
    "o corredor tem estacionamento?",
    "tem professor experiente?",
  ])("%s passa", (text) => {
    expect(prefilter(msg(text))).toEqual({ action: "pass", text });
  });

  it("só emoji passa", () => {
    expect(prefilter(msg("👊🔥"))).toEqual({ action: "pass", text: "👊🔥" });
  });

  it("texto muito longo é cortado em 2.000 caracteres", () => {
    const result = prefilter(msg("a".repeat(3000)));
    expect(result.action).toBe("pass");
    expect(result.action === "pass" && result.text.length).toBe(2000);
  });
});

describe("prefilter: ignorados", () => {
  it.each(["", "   "])("texto vazio %j é ignorado", (text) => {
    expect(prefilter(msg(text))).toEqual({ action: "ignore" });
  });

  it.each(["sticker", "reaction"] as const)("%s é ignorado", (type) => {
    expect(prefilter(msg(undefined, type))).toEqual({ action: "ignore" });
  });
});

describe("COPY", () => {
  it("apresentação cita o CT RBoxe Vitória, a ajuda do assistente, o professor e o site", () => {
    const text = COPY.disclosure();
    expect(text).toMatch(/assistente virtual/i);
    expect(text).toContain("CT RBoxe Vitória");
    expect(text).toMatch(/professor/i);
    expect(text).toContain("rboxe.com.br");
  });

  it("apresentação inclui o link de privacidade quando houver", () => {
    expect(COPY.disclosure("https://rboxe.com.br/privacidade")).toContain("https://rboxe.com.br/privacidade");
    expect(COPY.disclosure()).not.toMatch(/privacidade/i);
  });
  it("mensagens de conferência de valores apontam para a aba Vitória do site", () => {
    expect(COPY.priceCheck).toContain("https://rboxe.com.br/#planos");
    expect(COPY.priceCheck).toContain("*Vitória*");
    expect(COPY.priceCheckEscalate).toContain(COPY.priceCheck);
    expect(COPY.priceCheckEscalate).toMatch(/professor/i);
  });
});

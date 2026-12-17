import { describe, expect, it } from "vitest";
import { alertContact, formatContact, summaryFor, templateParam } from "../src/handoff/alert-text";

describe("formatContact", () => {
  it("formata celular brasileiro", () => {
    expect(formatContact("5527998833460")).toBe("+55 27 99883-3460");
  });
  it("formata fixo brasileiro", () => {
    expect(formatContact("552733334444")).toBe("+55 27 3333-4444");
  });
  it("outros números só ganham o +", () => {
    expect(formatContact("14155550123")).toBe("+14155550123");
  });
});

describe("templateParam", () => {
  it("deixa numa linha só e sem espaços repetidos", () => {
    expect(templateParam("Oi\n\ntudo   bem?\tsim")).toBe("Oi tudo bem? sim");
  });
  it("corta em 200 caracteres", () => {
    const result = templateParam("a".repeat(300));
    expect(result).toHaveLength(200);
    expect(result.endsWith("…")).toBe(true);
  });
});

describe("summaryFor", () => {
  it("usa o motivo da IA como está", () => {
    expect(summaryFor("ia: Lead com dor no joelho pergunta se pode treinar", "Tenho dor no joelho")).toBe("Lead com dor no joelho pergunta se pode treinar");
  });
  it("pré-filtro vira rótulo com trecho da mensagem do lead", () => {
    expect(summaryFor("cancelamento", "Quero cancelar meu plano")).toBe('Pedido de cancelamento: "Quero cancelar meu plano"');
    expect(summaryFor("pedido_humano", "quero falar com um atendente")).toBe('Pediu para falar com um professor: "quero falar com um atendente"');
  });
  it("motivo desconhecido usa o trecho da mensagem", () => {
    expect(summaryFor("outra_coisa", "mensagem do lead")).toBe('Atendimento: "mensagem do lead"');
  });
});

describe("alertContact", () => {
  it("número legível com link direto para a conversa", () => {
    expect(alertContact("5527998833460")).toBe("+55 27 99883-3460 (https://wa.me/5527998833460)");
  });
});

import { describe, expect, it } from "vitest";
import { debounceMs } from "../src/session/debounce";

describe("debounceMs", () => {
  it.each(["quanto custa?", "quero agendar.", "oi, eu queria saber como funcionam as aulas de vocês"])("frase completa espera o mínimo: %s", (text) => {
    expect(debounceMs(text, 2500, 8000)).toBe(2500);
  });

  it.each(["oi", "boa tarde", "queria saber"])("fragmento espera o máximo: %s", (text) => {
    expect(debounceMs(text, 2500, 8000)).toBe(8000);
  });
});

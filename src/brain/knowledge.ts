import base from "../../knowledge/base.md";

/** Texto da base de conhecimento, com preços, horários e links. Vai inteiro no prompt. */
export function loadKnowledge(): string {
  return base.trim();
}

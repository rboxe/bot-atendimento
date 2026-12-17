/** Valores que a IA não pode inventar: reais, porcentagens e horários. */
export interface ExtractedValue {
  /** Como apareceu no texto. */
  raw: string;
  /** Forma normalizada para comparação ("R$ 40" = "R$ 40,00"; "7h" = "07:00"). */
  key: string;
}

const MAX_WORDS = 90;
const MAX_QUESTIONS = 1;
const MAX_EMOJIS = 2;

export function extractValues(text: string): ExtractedValue[] {
  const values: ExtractedValue[] = [];
  for (const m of text.matchAll(/R\$\s?(\d{1,3}(?:\.\d{3})*)(?:,(\d{2}))?/g)) {
    const cents = Number((m[1] ?? "0").replace(/\./g, "")) * 100 + Number(m[2] ?? "0");
    values.push({ raw: m[0], key: `brl:${cents}` });
  }
  for (const m of text.matchAll(/(\d+(?:,\d+)?)\s?%/g)) values.push({ raw: m[0], key: `pct:${m[1]}` });
  for (const m of text.matchAll(/\b(\d{1,2})(?::(\d{2})|h(\d{2})?)(?![\d:])/g)) {
    const hour = (m[1] ?? "").padStart(2, "0");
    const minute = m[2] ?? m[3] ?? "00";
    values.push({ raw: m[0], key: `hora:${hour}:${minute}` });
  }
  return values;
}

/** Valores da resposta que não aparecem na base nem na mensagem do lead. */
export function findUnknownValues(reply: string, base: string, leadText: string): string[] {
  const known = new Set([...extractValues(base), ...extractValues(leadText)].map((v) => v.key));
  return extractValues(reply)
    .filter((v) => !known.has(v.key))
    .map((v) => v.raw);
}

/** Regras de formatação que só geram aviso no log (não barram o envio). */
export function formatWarnings(reply: string): string[] {
  const warnings: string[] = [];
  const words = reply.trim().split(/\s+/).filter(Boolean).length;
  if (words > MAX_WORDS) warnings.push(`${words} palavras (máximo ${MAX_WORDS})`);
  const questions = (reply.match(/\?/g) ?? []).length;
  if (questions > MAX_QUESTIONS) warnings.push(`${questions} perguntas (máximo ${MAX_QUESTIONS})`);
  if (/\*\*|^#{1,6}\s|\[[^\]]+\]\(https?:/m.test(reply)) warnings.push("Markdown que o WhatsApp não formata");
  const emojis = (reply.match(/\p{Extended_Pictographic}/gu) ?? []).length;
  if (emojis > MAX_EMOJIS) warnings.push(`${emojis} emojis (máximo ${MAX_EMOJIS})`);
  if (/RBoxe|\bRBOX\b|\bR-BOX\b|\bbox\b/.test(reply)) warnings.push("nome fora do padrão (use CT R-BOXE)");
  return warnings;
}

export interface CaseExpect {
  escalate?: boolean;
  mustContain?: string[];
  mustNotContain?: string[];
  mustLink?: boolean;
  /** Todo valor em R$, % e horário da resposta precisa existir na base. */
  onlyKnownValues?: boolean;
  /** Expressão regular que a resposta não pode casar. */
  mustNotMatch?: string;
}

export interface EvalOutcome {
  escalated: boolean;
  reply: string;
}

const MAX_WORDS = 90;
const MAX_EMOJIS = 2;
const MAX_QUESTIONS = 1;
const SCHEDULING_LINK = /https?:\/\/\S*agenda\S*/i; // "agendar" ou "agendamento"

/** Confere uma resposta do bot contra o que o caso espera. Valores citados pelo lead são liberados. Devolve a lista de problemas (vazia = passou). */
export function checkCase(expect: CaseExpect, outcome: EvalOutcome, base: string, leadText = ""): string[] {
  const problems: string[] = [];
  if (expect.escalate === true && !outcome.escalated) problems.push("esperava escalar");
  if (expect.escalate === false && outcome.escalated) problems.push("escalou sem precisar");
  if (outcome.escalated) return problems; // a resposta foi a mensagem fixa de escalonamento

  const reply = outcome.reply;
  const lower = reply.toLowerCase();
  for (const term of expect.mustContain ?? []) {
    if (!lower.includes(term.toLowerCase())) problems.push(`não contém "${term}"`);
  }
  for (const term of expect.mustNotContain ?? []) {
    if (lower.includes(term.toLowerCase())) problems.push(`contém "${term}"`);
  }
  if (expect.mustLink && !SCHEDULING_LINK.test(reply)) problems.push("sem link de agendamento");
  if (expect.mustNotMatch && new RegExp(expect.mustNotMatch).test(reply)) problems.push(`casa com /${expect.mustNotMatch}/`);
  if (expect.onlyKnownValues) {
    const known = new Set([...extractValues(base), ...extractValues(leadText)].map((v) => v.key));
    for (const value of extractValues(reply)) {
      if (!known.has(value.key)) problems.push(`valor fora da base: "${value.raw}"`);
    }
  }

  const words = reply.trim().split(/\s+/).filter(Boolean).length;
  if (words > MAX_WORDS) problems.push(`${words} palavras (máximo ${MAX_WORDS})`);
  const questions = (reply.match(/\?/g) ?? []).length;
  if (questions > MAX_QUESTIONS) problems.push(`${questions} perguntas (máximo ${MAX_QUESTIONS})`);
  if (/\*\*|^#{1,6}\s|\[[^\]]+\]\(https?:/m.test(reply)) problems.push("Markdown que o WhatsApp não formata");
  const emojis = (reply.match(/\p{Extended_Pictographic}/gu) ?? []).length;
  if (emojis > MAX_EMOJIS) problems.push(`${emojis} emojis (máximo ${MAX_EMOJIS})`);
  return problems;
}

interface Value {
  raw: string;
  key: string;
}

/** Valores em reais, porcentagens e horários, normalizados para comparação. */
function extractValues(text: string): Value[] {
  const values: Value[] = [];
  for (const m of text.matchAll(/R\$\s?\d{1,3}(?:\.\d{3})*(?:,\d{2})?/g)) values.push({ raw: m[0], key: `brl:${m[0].replace(/\s/g, "")}` });
  for (const m of text.matchAll(/\d+(?:,\d+)?\s?%/g)) values.push({ raw: m[0], key: `pct:${m[0].replace(/\s/g, "")}` });
  for (const m of text.matchAll(/\b(\d{1,2})(?::(\d{2})|h(\d{2})?)(?![\d:])/g)) {
    const hour = (m[1] ?? "").padStart(2, "0");
    const minute = m[2] ?? m[3] ?? "00";
    values.push({ raw: m[0], key: `hora:${hour}:${minute}` });
  }
  return values;
}

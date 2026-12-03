import { findUnknownValues, formatWarnings } from "../src/brain/values";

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
    for (const raw of findUnknownValues(reply, base, leadText)) problems.push(`valor fora da base: "${raw}"`);
  }
  problems.push(...formatWarnings(reply));
  return problems;
}

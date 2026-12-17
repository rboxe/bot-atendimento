const MAX_PARAM_LENGTH = 200;

/** Rótulos dos motivos de escalação que não vêm da IA. */
const LABELS: Record<string, string> = {
  cancelamento: "Pedido de cancelamento",
  financeiro: "Assunto financeiro (cobrança ou pagamento)",
  juridico: "Menção a Procon ou advogado",
  pedido_humano: "Pediu para falar com um professor",
  limite_diario: "Conversa longa (limite diário do bot)",
  valor_fora_da_base: "O bot não conseguiu confirmar valores",
  confianca_baixa: "O bot ficou em dúvida",
};

/** Número legível para o professor: "+55 27 99883-3460". */
export function formatContact(waId: string): string {
  const d = waId.replace(/\D/g, "");
  if (d.startsWith("55") && d.length === 13) return `+55 ${d.slice(2, 4)} ${d.slice(4, 9)}-${d.slice(9)}`;
  if (d.startsWith("55") && d.length === 12) return `+55 ${d.slice(2, 4)} ${d.slice(4, 8)}-${d.slice(8)}`;
  return `+${d}`;
}

/** Contato para o aviso ao professor: número legível e link direto para abrir a conversa. */
export function alertContact(waId: string): string {
  return `${formatContact(waId)} (https://wa.me/${waId.replace(/\D/g, "")})`;
}

/** Parâmetro de template do WhatsApp: uma linha, sem espaços repetidos, até 200 caracteres. */
export function templateParam(text: string): string {
  const oneLine = text.replace(/\s+/g, " ").trim();
  return oneLine.length <= MAX_PARAM_LENGTH ? oneLine : `${oneLine.slice(0, MAX_PARAM_LENGTH - 1)}…`;
}

/** Resumo do assunto para o aviso ao professor. */
export function summaryFor(reason: string, leadText: string): string {
  if (reason.startsWith("ia: ")) return templateParam(reason.slice(4));
  const excerpt = templateParam(leadText);
  const label = LABELS[reason] ?? (reason.startsWith("ia_") ? "Falha da IA ao responder" : "Atendimento");
  return templateParam(excerpt ? `${label}: "${excerpt}"` : label);
}

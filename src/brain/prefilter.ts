import type { InboundMessage } from "../types";

export type PrefilterResult =
  | { action: "pass"; text: string }
  | { action: "escalate"; reason: string }
  | { action: "optout" }
  | { action: "ignore" };

const MAX_TEXT_LENGTH = 2000;

/** Temas que vão direto para o professor, comparados como palavras inteiras e sem acento. */
const ESCALATE_TERMS: Array<[reason: string, pattern: RegExp]> = [
  ["cancelamento", /\b(cancelar|cancelamento|cancela)\b/],
  ["financeiro", /\b(reembolso|estorno|cobranca|cobrancas|boleto|boletos)\b/],
  ["saude", /\b(lesao|lesoes|lesionado|lesionada|dor|dores|machucado|machucada|machuquei|gestante|gravida)\b/],
  ["juridico", /\b(procon|advogado|advogada|processo judicial)\b/],
  ["pedido_humano", /\b(atendente|falar com (um |uma |o |a |algum |alguma )?(professor|professora|humano|pessoa|alguem|atendente))\b/],
];

/** Opt-out: a mensagem inteira é o comando, ou uma frase clara de parar. */
const OPTOUT_EXACT = new Set(["parar", "pare", "sair", "stop", "descadastrar", "cancelar mensagens"]);
const OPTOUT_PHRASES = /\b(nao quero mais (receber|mensagens?)|pare de me mandar|parem de me mandar|para de me mandar)\b/;

/** Decide, sem IA, o que fazer com a mensagem recebida. */
export function prefilter(msg: InboundMessage): PrefilterResult {
  if (msg.type === "sticker" || msg.type === "reaction") return { action: "ignore" };
  if (msg.type === "audio" || msg.type === "image" || msg.type === "video" || msg.type === "document") {
    return { action: "escalate", reason: "media" };
  }

  const text = (msg.text ?? "").trim();
  if (text === "") return { action: "ignore" };

  const normalized = normalize(text);
  const bare = normalized.replace(/[^\p{L}\p{N} ]/gu, "").trim();
  if (OPTOUT_EXACT.has(bare) || OPTOUT_PHRASES.test(normalized)) return { action: "optout" };

  for (const [reason, pattern] of ESCALATE_TERMS) {
    if (pattern.test(normalized)) return { action: "escalate", reason };
  }

  return { action: "pass", text: text.slice(0, MAX_TEXT_LENGTH) };
}

/** Minúsculas, sem acentos e com espaços simples. */
function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ");
}

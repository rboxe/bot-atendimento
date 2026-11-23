/** Quanto esperar por mais mensagens: pouco se a frase parece completa, mais se parece um pedaço. */
export function debounceMs(text: string, min: number, max: number): number {
  const trimmed = text.trim();
  const words = trimmed.split(/\s+/).filter(Boolean).length;
  return /[?.!]$/.test(trimmed) || words > 8 ? min : max;
}

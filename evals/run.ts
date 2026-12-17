/**
 * Avaliação do bot contra a API real da Anthropic, sem WhatsApp nem D1.
 * Uso: ANTHROPIC_API_KEY=... npm run eval
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { parse } from "yaml";
import { askClaude, type ClaudeLike } from "../src/brain/claude";
import { prefilter } from "../src/brain/prefilter";
import { buildRequest } from "../src/brain/prompt";
import { findUnknownValues } from "../src/brain/values";
import { checkCase, type CaseExpect, type EvalOutcome } from "./check";

interface EvalCase {
  id: string;
  input: string | string[];
  expect: CaseExpect;
}

const MIN_CONFIDENCE = 0.6;
const PRICE = { input: 0.1, cacheRead: 0.01, cacheWrite: 0.2, output: 0.5 }; // US$ por milhão de tokens (Haiku 5.5, cache de 1 h)

const root = path.join(import.meta.dirname, "..");
const base = readFileSync(path.join(root, "knowledge/base.md"), "utf8").trim();
const suites = parse(readFileSync(path.join(import.meta.dirname, "cases.yaml"), "utf8")) as Record<string, EvalCase[]>;

const apiKey = process.env.ANTHROPIC_API_KEY;
if (!apiKey) {
  console.error("Defina ANTHROPIC_API_KEY antes de rodar.");
  process.exit(2);
}
const anthropic = new Anthropic({ apiKey });
const claude: ClaudeLike = { create: (req, opts) => anthropic.messages.create({ ...req, stream: false }, { signal: opts.signal }) };

let failed = 0;
let total = 0;
let costUsd = 0;
let retries = 0;

function addCost(u: { input_tokens?: number | null; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null; output_tokens?: number | null }): void {
  costUsd +=
    ((u.input_tokens ?? 0) * PRICE.input +
      (u.cache_read_input_tokens ?? 0) * PRICE.cacheRead +
      (u.cache_creation_input_tokens ?? 0) * PRICE.cacheWrite +
      (u.output_tokens ?? 0) * PRICE.output) /
    1e6;
}

for (const [suite, cases] of Object.entries(suites)) {
  console.log(`\n## ${suite}`);
  for (const c of cases) {
    total++;
    const inputs = Array.isArray(c.input) ? c.input : [c.input];
    const outcome = await run(inputs);
    const problems = checkCase(c.expect, outcome, base, inputs.join("\n"));
    if (problems.length > 0) failed++;
    const status = problems.length === 0 ? "PASS" : "FAIL";
    console.log(`${status} ${c.id}${problems.length ? ` — ${problems.join("; ")}` : ""}`);
    const shown = outcome.escalated ? `[escalou: ${outcome.reason}]` : outcome.reply;
    console.log(shown.split("\n").map((line) => `     | ${line}`).join("\n"));
  }
}

console.log(`\n${total - failed}/${total} passaram. Novas tentativas pelo validador: ${retries}. Custo estimado: US$ ${costUsd.toFixed(4)}`);
process.exit(failed > 0 ? 1 : 0);

async function run(inputs: string[]): Promise<EvalOutcome & { reason?: string }> {
  const at = new Date();
  const results = inputs.map((text, i) => prefilter({ waId: "eval", wamid: `eval.${i}`, type: "text", text, at }));
  const blocked = results.find((r) => r.action === "escalate" || r.action === "optout");
  if (blocked) return { escalated: true, reply: "", reason: `pré-filtro: ${blocked.action === "escalate" ? blocked.reason : "optout"}` };

  const texts = results.flatMap((r) => (r.action === "pass" ? [r.text] : []));
  const turnText = texts.join("\n");
  const requestFor = (correction?: string) =>
    buildRequest({ baseMd: base, history: [], turnText, stage: "novo", now: at, tz: "America/Sao_Paulo", correction });

  let answer = await askClaude(claude, requestFor(), 30_000);
  if (!answer.ok) return { escalated: true, reply: "", reason: `ia_${answer.reason}` };
  addCost(answer.usage);

  // Mesmo validador do turno: 1 nova tentativa; falhou de novo, escala.
  const unknown = findUnknownValues(answer.reply.reply, base, turnText);
  if (unknown.length > 0 && !answer.reply.escalate) {
    retries++;
    const retry = await askClaude(
      claude,
      requestFor(`na resposta anterior você citou ${unknown.join(", ")}, que não está na base de conhecimento. Responda de novo usando só valores, horários e porcentagens que estejam na base.`),
      30_000,
    );
    if (retry.ok) addCost(retry.usage);
    if (!retry.ok || findUnknownValues(retry.reply.reply, base, turnText).length > 0) {
      return { escalated: true, reply: "", reason: `valor_fora_da_base (${unknown.join(", ")})` };
    }
    answer = retry;
  }

  const r = answer.reply;
  const escalated = r.escalate || r.confidence < MIN_CONFIDENCE;
  // Quando a IA escala, a reply dela é enviada ao lead: mostrar junto.
  const reason = r.escalate ? `ia: ${r.escalate_reason} | enviaria: ${r.reply}` : `confiança ${r.confidence}`;
  return { escalated, reply: r.reply, reason };
}

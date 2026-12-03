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

console.log(`\n${total - failed}/${total} passaram. Custo estimado: US$ ${costUsd.toFixed(4)}`);
process.exit(failed > 0 ? 1 : 0);

async function run(inputs: string[]): Promise<EvalOutcome & { reason?: string }> {
  const at = new Date();
  const results = inputs.map((text, i) => prefilter({ waId: "eval", wamid: `eval.${i}`, type: "text", text, at }));
  const blocked = results.find((r) => r.action === "escalate" || r.action === "optout");
  if (blocked) return { escalated: true, reply: "", reason: `pré-filtro: ${blocked.action === "escalate" ? blocked.reason : "optout"}` };

  const texts = results.flatMap((r) => (r.action === "pass" ? [r.text] : []));
  const request = buildRequest({ baseMd: base, history: [], turnText: texts.join("\n"), stage: "novo", now: at, tz: "America/Sao_Paulo" });
  const answer = await askClaude(claude, request, 30_000);
  if (!answer.ok) return { escalated: true, reply: "", reason: `ia_${answer.reason}` };

  const u = answer.usage;
  costUsd +=
    ((u.input_tokens ?? 0) * PRICE.input +
      (u.cache_read_input_tokens ?? 0) * PRICE.cacheRead +
      (u.cache_creation_input_tokens ?? 0) * PRICE.cacheWrite +
      (u.output_tokens ?? 0) * PRICE.output) /
    1e6;

  const r = answer.reply;
  const escalated = r.escalate || r.confidence < MIN_CONFIDENCE;
  return { escalated, reply: r.reply, reason: r.escalate ? `ia: ${r.escalate_reason}` : `confiança ${r.confidence}` };
}

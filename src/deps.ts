import Anthropic from "@anthropic-ai/sdk";
import type { ClaudeLike } from "./brain/claude";
import { loadKnowledge } from "./brain/knowledge";
import { loadConfig, type Config } from "./config/config";
import { createOutbox, type Outbox } from "./whatsapp/outbox";
import { createYCloudClient } from "./whatsapp/ycloud";

/** Tudo de que a lógica do bot precisa, injetável nos testes. */
export interface Deps {
  db: D1Database;
  config: Config;
  outbox: Outbox;
  claude: ClaudeLike;
  baseMd: string;
  now(): Date;
  /** Pausa entre mensagens seguidas (ex.: apresentação e resposta). */
  sleep(ms: number): Promise<void>;
}

export function buildDeps(env: Env): Deps {
  const config = loadConfig(env);
  const anthropic = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 0 });
  return {
    db: env.DB,
    config,
    outbox: createOutbox(config.botMode, createYCloudClient(env.YCLOUD_API_KEY, config.businessPhone)),
    claude: { create: (req, opts) => anthropic.messages.create({ ...req, stream: false }, { signal: opts.signal }) },
    baseMd: loadKnowledge(),
    now: () => new Date(),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  };
}

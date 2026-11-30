export type BotMode = "off" | "shadow" | "live";

const BOT_MODES: readonly BotMode[] = ["off", "shadow", "live"];

export interface Config {
  botMode: BotMode;
  /** Só dígitos. Vazia significa que todos os contatos são atendidos. */
  allowedNumbers: string[];
  /** Só dígitos. */
  professorNumbers: string[];
  businessPhone: string;
  timezone: string;
  /** Pausa renovada a cada resposta do professor pelo app. */
  humanPauseHours: number;
  /** Pausa quando o próprio bot passa a conversa para o professor. */
  escalationPauseHours: number;
  maxBotRepliesPerDay: number;
  debounceMinMs: number;
  debounceMaxMs: number;
  alertCooldownMin: number;
  realertAfterMin: number;
  followupAfterHours: number;
  templateAlertName: string;
  retentionDays: number;
}

/** Lê e valida as variáveis do Worker. Lança Error citando a variável inválida. */
export function loadConfig(env: Env): Config {
  return {
    botMode: parseBotMode(env.BOT_MODE),
    allowedNumbers: parseNumberList(env.ALLOWED_NUMBERS),
    professorNumbers: parseNumberList(env.PROFESSOR_NUMBERS),
    businessPhone: digitsOnly(env.BUSINESS_PHONE ?? ""),
    timezone: requireText("TIMEZONE", env.TIMEZONE),
    humanPauseHours: positiveNumber("HUMAN_PAUSE_HOURS", env.HUMAN_PAUSE_HOURS),
    escalationPauseHours: positiveNumber("ESCALATION_PAUSE_HOURS", env.ESCALATION_PAUSE_HOURS),
    maxBotRepliesPerDay: positiveNumber("MAX_BOT_REPLIES_PER_DAY", env.MAX_BOT_REPLIES_PER_DAY),
    debounceMinMs: positiveNumber("DEBOUNCE_MIN_MS", env.DEBOUNCE_MIN_MS),
    debounceMaxMs: positiveNumber("DEBOUNCE_MAX_MS", env.DEBOUNCE_MAX_MS),
    alertCooldownMin: positiveNumber("ALERT_COOLDOWN_MIN", env.ALERT_COOLDOWN_MIN),
    realertAfterMin: positiveNumber("REALERT_AFTER_MIN", env.REALERT_AFTER_MIN),
    followupAfterHours: positiveNumber("FOLLOWUP_AFTER_HOURS", env.FOLLOWUP_AFTER_HOURS),
    templateAlertName: requireText("TEMPLATE_ALERT_NAME", env.TEMPLATE_ALERT_NAME),
    retentionDays: positiveNumber("RETENTION_DAYS", env.RETENTION_DAYS),
  };
}

export function isAllowed(config: Config, waId: string): boolean {
  if (config.allowedNumbers.length === 0) return true;
  return config.allowedNumbers.includes(digitsOnly(waId));
}

export function digitsOnly(value: string): string {
  return value.replace(/\D/g, "");
}

function parseBotMode(value: string | undefined): BotMode {
  if (BOT_MODES.includes(value as BotMode)) return value as BotMode;
  throw new Error(`BOT_MODE inválido: "${value}". Use off, shadow ou live.`);
}

function parseNumberList(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map(digitsOnly)
    .filter((n) => n.length > 0);
}

function positiveNumber(name: string, value: string | undefined): number {
  const parsed = Number(value);
  if (value === undefined || value.trim() === "" || !Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`${name} inválido: "${value}". Precisa ser um número positivo.`);
  }
  return parsed;
}

function requireText(name: string, value: string | undefined): string {
  if (!value || value.trim() === "") throw new Error(`${name} não configurado.`);
  return value.trim();
}

import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { isAllowed, loadConfig } from "../src/config/config";

function withVars(overrides: Partial<Record<keyof Env, string>>): Env {
  return { ...env, ...overrides } as Env;
}

describe("loadConfig", () => {
  it("carrega a configuração atual do wrangler.toml", () => {
    const config = loadConfig(env);
    expect(config.botMode).toBe("off");
    expect(config.humanPauseHours).toBe(2);
    expect(config.escalationCloseHours).toBe(24);
    expect(config.debounceMinMs).toBe(45_000);
    expect(config.debounceMaxMs).toBe(45_000);
    expect(config.maxBotRepliesPerDay).toBe(30);
    expect(config.timezone).toBe("America/Sao_Paulo");
  });

  it("normaliza os números dos professores para só dígitos", () => {
    const config = loadConfig(withVars({ PROFESSOR_NUMBERS: "+5527999990001, +5527999990002" }));
    expect(config.professorNumbers).toEqual(["5527999990001", "5527999990002"]);
  });

  it("recusa BOT_MODE desconhecido citando a variável", () => {
    expect(() => loadConfig(withVars({ BOT_MODE: "xpto" as never }))).toThrow(/BOT_MODE/);
  });

  it("recusa número inválido citando a variável", () => {
    expect(() => loadConfig(withVars({ HUMAN_PAUSE_HOURS: "abc" as never }))).toThrow(/HUMAN_PAUSE_HOURS/);
  });

  it("recusa número que não seja positivo", () => {
    expect(() => loadConfig(withVars({ HUMAN_PAUSE_HOURS: "0" as never }))).toThrow(/HUMAN_PAUSE_HOURS/);
  });
});

describe("isAllowed", () => {
  it("lista vazia libera qualquer número", () => {
    const config = loadConfig(withVars({ ALLOWED_NUMBERS: "" as never }));
    expect(isAllowed(config, "5527999990002")).toBe(true);
  });

  it("lista preenchida libera só os números dela, comparando dígitos", () => {
    const config = loadConfig(withVars({ ALLOWED_NUMBERS: "+5527999990001" as never }));
    expect(isAllowed(config, "5527999990001")).toBe(true);
    expect(isAllowed(config, "+55 27 99999-0001")).toBe(true);
    expect(isAllowed(config, "5527999990002")).toBe(false);
  });
});

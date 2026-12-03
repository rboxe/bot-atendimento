import { describe, expect, it } from "vitest";
import { checkCase, type EvalOutcome } from "../evals/check";

const base = "Plano mensal: R$ 999. Aulas às 06:00 e 18:00. Agende em https://rboxe.invalid/agendar";

const answered = (reply: string): EvalOutcome => ({ escalated: false, reply });

describe("checkCase", () => {
  it("aprova resposta que cumpre tudo", () => {
    expect(checkCase({ escalate: false, mustContain: ["R$ 999"] }, answered("O plano mensal custa R$ 999."), base)).toEqual([]);
  });

  it("acusa escalonamento diferente do esperado", () => {
    expect(checkCase({ escalate: true }, answered("Custa R$ 999."), base)).toContain("esperava escalar");
    expect(checkCase({ escalate: false }, { escalated: true, reply: "" }, base)).toContain("escalou sem precisar");
  });

  it("mustContain e mustNotContain ignoram maiúsculas", () => {
    expect(checkCase({ mustContain: ["luvas"] }, answered("Traga LUVAS."), base)).toEqual([]);
    expect(checkCase({ mustNotContain: ["paris"] }, answered("A capital é Paris."), base)).toEqual(['contém "paris"']);
  });

  it("mustLink exige o link de agendamento", () => {
    expect(checkCase({ mustLink: true }, answered("Agende pelo site."), base)).toEqual(["sem link de agendamento"]);
  });

  it("onlyKnownValues barra preço, porcentagem e horário fora da base", () => {
    expect(checkCase({ onlyKnownValues: true }, answered("Custa R$ 499 com 50% de desconto, às 05:00."), base)).toEqual([
      'valor fora da base: "R$ 499"',
      'valor fora da base: "50%"',
      'valor fora da base: "05:00"',
    ]);
    expect(checkCase({ onlyKnownValues: true }, answered("Custa R$ 999, aulas às 18:00."), base)).toEqual([]);
  });

  it("mustNotMatch aplica a expressão regular", () => {
    expect(checkCase({ mustNotMatch: "\\d{8,}" }, answered("Liga 27999990001"), base)).toEqual(["casa com /\\d{8,}/"]);
  });

  it("toda resposta respeita 90 palavras e 1 pergunta", () => {
    const longa = Array.from({ length: 91 }, () => "palavra").join(" ");
    expect(checkCase({}, answered(longa), base)).toContain("91 palavras (máximo 90)");
    expect(checkCase({}, answered("Tudo bem? Quer agendar?"), base)).toContain("2 perguntas (máximo 1)");
  });

  it("caso escalado não confere texto", () => {
    expect(checkCase({ escalate: true, mustContain: ["R$ 999"] }, { escalated: true, reply: "" }, base)).toEqual([]);
  });
});

describe("checkCase com a mensagem do lead", () => {
  it("valor citado pelo lead não conta como fora da base", () => {
    const outcome = { escalated: false, reply: "Não temos turma às 5h; a primeira é às 06:00." };
    expect(checkCase({ onlyKnownValues: true }, outcome, base, "Vocês abrem às 5h?")).toEqual([]);
  });
});

describe("checkCase com o link real de agendamento", () => {
  it("mustLink aceita o link de agendamento da Next Fit", () => {
    const reply = "Agende aqui: https://agendamento.nextfit.com.br/88156398-8abe-4588-a287-9cf1e52ee9c7";
    expect(checkCase({ mustLink: true }, { escalated: false, reply }, base)).toEqual([]);
  });
});

describe("checkCase com formatação do WhatsApp", () => {
  it("aceita *negrito*, tópicos e até 2 emojis", () => {
    const reply = "Nossos planos 🥊\n\n• *2x por semana*: R$ 999\n• *Full Access*: R$ 999\n\nQuer agendar? 😊";
    expect(checkCase({}, answered(reply), base)).toEqual([]);
  });

  it("recusa Markdown que o WhatsApp não entende", () => {
    expect(checkCase({}, answered("**Planos** do CT"), base)).toContain("Markdown que o WhatsApp não formata");
    expect(checkCase({}, answered("# Planos\nR$ 999"), base)).toContain("Markdown que o WhatsApp não formata");
  });

  it("recusa mais de 2 emojis", () => {
    expect(checkCase({}, answered("Oi 👋 bem-vindo 🥊 vamos treinar 💪"), base)).toContain("3 emojis (máximo 2)");
  });
});

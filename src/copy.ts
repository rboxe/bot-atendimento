/** Textos fixos enviados pelo bot. Sem promessa de prazo. */
export const COPY = {
  escalate:
    "Sou uma assistente virtual e não tenho domínio sobre esse assunto, por isso vou passar sua mensagem para um professor do CT. Ele vai te chamar no WhatsApp pelo número dele em breve.\n\nEnquanto isso, pode continuar me perguntando o que quiser sobre o CT.",
  /** Para pedido de professor e limite diário, em que "não tenho domínio" não faz sentido. */
  escalateRequested:
    "Vou passar sua mensagem para um professor do CT. Ele vai te chamar no WhatsApp pelo número dele em breve.\n\nEnquanto isso, pode continuar me perguntando o que quiser sobre o CT.",
  mediaRetry: "Não consegui ouvir nem ver por aqui. Pode me escrever em texto?",
  optout: "Tudo bem, não vou mais te mandar mensagens automáticas. Se precisar, é só escrever.",
  aiError: "Tive um problema para responder agora. Vou passar sua mensagem para um professor do CT, e ele vai te chamar no WhatsApp pelo número dele em breve.",
  disclosure: (privacyUrl?: string) =>
    [
      "Oi! 👋 Sou a assistente virtual do *CT R-BOXE Vitória*.",
      "Posso te ajudar com horários, planos e valores, aula experimental gratuita, matrícula e o que mais você quiser saber sobre o CT.",
      "Se preferir falar com um professor, é só pedir.",
      `Para conhecer o CT e ver fotos, acesse https://rboxe.com.br${privacyUrl ? `\nPrivacidade: ${privacyUrl}` : ""}`,
    ].join("\n\n"),
  priceCheck:
    "Para não te passar nenhum valor errado, confira os planos atualizados de Vitória: https://rboxe.com.br/planos-vitoria 💪",
  priceCheckEscalate:
    "Para não te passar nenhum valor errado, confira os planos atualizados de Vitória: https://rboxe.com.br/planos-vitoria 💪\n\nVou passar sua mensagem para um professor do CT confirmar com você. Ele vai te chamar no WhatsApp pelo número dele em breve.",
  followup: "Oi! Passando para saber se ficou alguma dúvida sobre as aulas do CT R-BOXE. Se quiser, é só responder por aqui.",
} as const;

/** Textos fixos enviados pelo bot. Sem promessa de prazo. */
export const COPY = {
  escalate: "Vou chamar um professor para te ajudar com isso. Ele te responde por aqui em breve.",
  media: "Recebi! Vou passar para um professor ver, e ele te responde por aqui em breve.",
  optout: "Tudo bem, não vou mais te mandar mensagens automáticas. Se precisar, é só escrever.",
  aiError: "Tive um problema para responder agora. Vou chamar um professor para te ajudar, ele te responde por aqui em breve.",
  disclosure: (privacyUrl?: string) =>
    [
      "Oi! 👋 Sou a assistente virtual do *CT RBoxe Vitória*.",
      "Posso te ajudar com horários, planos e valores, aula experimental gratuita, matrícula e o que mais você quiser saber sobre o CT.",
      "Se preferir falar com um professor, é só pedir.",
      `Para conhecer o CT e ver fotos, acesse https://rboxe.com.br${privacyUrl ? `\nPrivacidade: ${privacyUrl}` : ""}`,
    ].join("\n\n"),
  priceCheck:
    "Para não te passar nenhum valor errado, confira os planos atualizados no site, tocando em *Vitória*: https://rboxe.com.br/#planos 💪",
  priceCheckEscalate:
    "Para não te passar nenhum valor errado, confira os planos atualizados no site, tocando em *Vitória*: https://rboxe.com.br/#planos 💪\n\nVou chamar um professor para confirmar com você, e ele te responde por aqui em breve.",
  followup: "Oi! Passando para saber se ficou alguma dúvida sobre as aulas da RBoxe. Se quiser, é só responder por aqui.",
} as const;

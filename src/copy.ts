/** Textos fixos enviados pelo bot. Sem promessa de prazo. */
export const COPY = {
  escalate: "Vou chamar um professor para te ajudar com isso. Ele te responde por aqui em breve.",
  media: "Recebi! Vou passar para um professor ver, e ele te responde por aqui em breve.",
  optout: "Tudo bem, não vou mais te mandar mensagens automáticas. Se precisar, é só escrever.",
  aiError: "Tive um problema para responder agora. Vou chamar um professor para te ajudar, ele te responde por aqui em breve.",
  disclosure: (privacyUrl?: string) =>
    `Oi! Sou a assistente virtual da RBoxe e tiro dúvidas sobre aulas, horários e planos. Se preferir falar com um professor, é só pedir.${privacyUrl ? ` Privacidade: ${privacyUrl}` : ""}`,
  followup: "Oi! Passando para saber se ficou alguma dúvida sobre as aulas da RBoxe. Se quiser, é só responder por aqui.",
} as const;

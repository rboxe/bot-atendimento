# bot-atendimento

Bot de atendimento da RBoxe no WhatsApp de Vix. Responde leads e alunos com o Claude Haiku 5.5 a partir da base de conhecimento, passa para um professor o que foge do padrão e faz follow-up. O professor continua respondendo pelo app do WhatsApp Business no mesmo número (coexistência).

- Spec: `docs/superpowers/specs/2026-11-17-bot-whatsapp-vix-design.md`
- Plano: `docs/superpowers/plans/2026-11-17-bot-whatsapp-vix.md`
- Formatos da YCloud: `docs/ycloud-notes.md`
- Consultas de acompanhamento: `docs/queries.sql`

## Desenvolvimento

Requer Node 22 ou superior.

```bash
npm install
npm test            # testes unitários e de ponta a ponta (Vitest no runtime de Workers)
npm run typecheck
```

Para rodar local, copie `.dev.vars.example` para `.dev.vars` e use `npx wrangler dev`.

## Configuração

| Onde | O que |
|---|---|
| `wrangler.toml` `[vars]` | `BOT_MODE`, `ALLOWED_NUMBERS`, `BUSINESS_PHONE`, tempos e limites |
| Segredos (`wrangler secret put`) | `ANTHROPIC_API_KEY`, `YCLOUD_API_KEY`, `YCLOUD_WEBHOOK_SECRET`, `PROFESSOR_NUMBERS` |
| `knowledge/base.md` | Base de conhecimento, com preços, horários e links |

`BOT_MODE`: `off` (grava, não responde), `shadow` (gera a resposta e grava, sem enviar) ou `live`.
`ALLOWED_NUMBERS`: se preenchida, o bot só atende esses números; vazia, atende todos.

## Primeiro deploy

1. **Infraestrutura** (já feita): `iac/terraform/backend` cria o bucket R2 do estado e `iac/terraform/application` cria o banco D1, no workspace `rboxe-prod`. O id do banco está no `wrangler.toml`.
2. **Tabelas:**
   ```bash
   npx wrangler d1 migrations apply DB --remote
   ```
3. **Deploy** com `BOT_MODE = "off"`:
   ```bash
   npx wrangler deploy
   ```
   Anote a URL do Worker (`https://bot-atendimento.<conta>.workers.dev`).
4. **Webhook na YCloud** (Developers > Webhook > Add Endpoint):
   - URL: `https://bot-atendimento.<conta>.workers.dev/webhook/ycloud`
   - Eventos: `whatsapp.inbound_message.received`, `whatsapp.smb.message.echoes`, `whatsapp.message.updated`, `whatsapp.smb.history`
   - Guarde o segredo (`whsec_...`) mostrado ao criar.
5. **Segredos** (digitar no terminal; o valor não aparece na tela):
   ```bash
   npx wrangler secret put YCLOUD_WEBHOOK_SECRET
   npx wrangler secret put YCLOUD_API_KEY
   npx wrangler secret put ANTHROPIC_API_KEY
   npx wrangler secret put PROFESSOR_NUMBERS   # ex.: +5527999990001,+5527999990002
   ```
6. **Template de aviso ao professor:** na YCloud, criar o template de utilidade `aviso_professor` em português (`pt_BR`), com dois parâmetros no corpo:
   ```
   Nova conversa para você atender no CT R-BOXE Vitória.

   Contato: {{1}}
   Assunto: {{2}}

   Chame o aluno pelo seu WhatsApp para continuar o atendimento.
   ```
   `{{1}}` recebe o número do lead com o link wa.me e `{{2}}` o resumo do assunto. O professor responde pelo número pessoal dele. Esperar a aprovação da Meta e só então cadastrar `PROFESSOR_NUMBERS`.
7. **Conectar o número de Vix** por QR code na YCloud **só depois** dos passos 3 a 5. A Meta envia o histórico de até 6 meses uma única vez, nas 24 h após a conexão, e ele precisa chegar ao webhook.
8. **Testes reais:** preencher `BUSINESS_PHONE` com o número de Vix, deixar `ALLOWED_NUMBERS` só com o número de teste, mudar `BOT_MODE` para `live` e fazer deploy.
9. **Lançamento:** uma semana em `shadow` sem lista (revisar com a consulta 5 de `docs/queries.sql`), depois `live`.

## Acompanhamento

- Logs em tempo real: `npx wrangler tail` (uma linha JSON `event: "turn"` por resposta, com o contato em hash).
- Consultas: `docs/queries.sql`.

## Pendências antes de finalizar o projeto

Ver o fim do plano: validador de respostas por código (valores, horários, limite de palavras).

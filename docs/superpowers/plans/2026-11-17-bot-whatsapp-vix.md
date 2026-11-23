# Bot de WhatsApp RBoxe (Vix): plano de implementação

> **Para agentes:** SUB-SKILL OBRIGATÓRIA: use superpowers:subagent-driven-development (recomendado) ou superpowers:executing-plans para implementar este plano tarefa por tarefa. Os passos usam checkbox (`- [ ]`) para acompanhamento.

**Objetivo:** Worker na Cloudflare que recebe webhooks da YCloud, responde leads com o Claude Haiku 5.5 usando fatos validados por código, passa para o professor o que foge do padrão e faz follow-up.

**Arquitetura:** o Worker valida e grava cada webhook e o encaminha a um Durable Object por contato, que junta mensagens e processa um turno de cada vez. Estado e tarefas ficam no D1, e um Cron executa follow-ups, reavisos e limpeza. Toda chamada externa (Anthropic, YCloud, relógio) passa por interfaces injetadas, para os testes usarem versões falsas.

**Stack:** TypeScript (`strict`), Cloudflare Workers + Durable Objects (com SQLite) + D1 + Cron Triggers, Wrangler, `@anthropic-ai/sdk`, `yaml`, Vitest com `@cloudflare/vitest-pool-workers`, Terraform com o provider `cloudflare/cloudflare` 5.x e Docker Compose.

**Spec:** `docs/superpowers/specs/2026-11-17-bot-whatsapp-vix-design.md`

## Restrições globais

- Modelo `claude-haiku-5-5`, `thinking: {type: "disabled"}`, `max_tokens: 400`, timeout de 8 s.
- Cache de 1 hora (`cache_control: {type: "ephemeral", ttl: "1h"}`) no fim do bloco `system`. Nada variável (data, hora, etapa, nome) dentro do `system`.
- Histórico enviado à IA: últimas 12 mensagens. Nunca enviar o telefone do contato.
- Resposta do bot: no máximo 60 palavras e 1 ponto de interrogação, em uma única mensagem.
- Nenhum dígito na resposta da IA fora de placeholder `{{chave}}`, exceto números presentes na mensagem do lead no mesmo turno.
- `confidence` abaixo de 0,6 escala.
- Mensagem livre só até 24 h após a última mensagem do contato. Depois, só template.
- Valores iniciais das vars: `BOT_MODE=shadow`, `HUMAN_PAUSE_HOURS=12`, `MAX_BOT_REPLIES_PER_DAY=6`, `DEBOUNCE_MIN_MS=2500`, `DEBOUNCE_MAX_MS=8000`, `ALERT_COOLDOWN_MIN=15`, `REALERT_AFTER_MIN=120`, `FOLLOWUP_AFTER_HOURS=20`, `RETENTION_DAYS=90`, `TIMEZONE=America/Sao_Paulo`.
- Segredos só via `wrangler secret` e `.dev.vars`, nunca no git: `ANTHROPIC_API_KEY`, `YCLOUD_API_KEY`, `YCLOUD_WEBHOOK_SECRET`, `PROFESSOR_NUMBERS`.
- Textos fixos ao lead ficam em `src/copy.ts`, em português, sem promessa de prazo.
- Todo o repositório em um só git (`git@github.com:rboxe/bot-atendimento.git`). Nenhuma API não oficial do WhatsApp.
- Todo comando `npx`, `npm` ou `terraform` deste plano roda dentro do container: `docker compose run --rm app <comando>` para Node e `terraform` local para o Terraform. Nada é instalado na máquina do dono além do Docker.
- O Terraform cria só os bancos D1 (`bot-atendimento-dev` e `bot-atendimento`) e o bucket do estado. Worker, Durable Object, Cron, variáveis, migrações SQL e segredos ficam com o `wrangler`. Nenhum segredo em arquivo `.tf` ou no estado.
- Ambientes do `wrangler.toml`: `[env.dev]` (Worker `bot-atendimento-dev`) e `[env.prod]` (Worker `bot-atendimento`). Bindings e vars são repetidos em cada ambiente, porque o Wrangler não os herda.

## Foco da revisão

Situações que a spec implica e que mais podem dar errado, cada uma com teste na tarefa dona do código:

1. **Webhook duplicado** (a YCloud reenvia): o mesmo `wamid` processado duas vezes não gera duas respostas. Teste na Tarefa 9.
2. **Eco chegando durante a chamada à IA:** o professor responde enquanto o Claude pensa, e o bot não pode enviar. Reler a pausa logo antes de enviar. Teste na Tarefa 11.
3. **Mensagem nova durante a chamada à IA:** não pode se perder nem gerar resposta em paralelo. Ela entra no próximo turno. Teste na Tarefa 10.
4. **Texto vazio, só emoji ou muito longo:** só emoji segue para a IA. Texto vazio é ignorado. Texto acima de 2.000 caracteres é cortado antes da IA. Teste na Tarefa 6.
5. **Anthropic indisponível ou lenta** (429, 5xx, timeout): o lead recebe a mensagem fixa de escalonamento e o professor é avisado, sem resposta duplicada. Teste na Tarefa 7.

---

## Mapa de arquivos

| Arquivo | Responsabilidade |
|---|---|
| `src/index.ts` | Handlers `fetch` e `scheduled`, exporta o Durable Object |
| `src/types.ts` | Tipos compartilhados (`Env`, `Config`, `BotEvent`, `Deps`...) |
| `src/config/config.ts` | Lê e valida vars e segredos |
| `src/config/hours.ts` | Horário comercial e próxima abertura |
| `src/copy.ts` | Textos fixos enviados ao lead e ao professor |
| `src/store/*.ts` | Acesso ao D1, um arquivo por tabela |
| `src/brain/facts.ts` | Carrega `facts.yaml` e preenche placeholders |
| `src/brain/validate.ts` | Valida a resposta da IA |
| `src/brain/prefilter.ts` | Pré-filtro por palavras e tipo de mídia |
| `src/brain/prompt.ts` | Monta a requisição ao Claude |
| `src/brain/claude.ts` | Chama o Claude e normaliza o resultado |
| `src/whatsapp/ycloud.ts` | Cliente YCloud |
| `src/whatsapp/outbox.ts` | Aplica `BOT_MODE` antes de enviar |
| `src/webhook/signature.ts` | Verifica `YCloud-Signature` |
| `src/webhook/parse.ts` | Converte payload YCloud em `BotEvent` |
| `src/session/contact-session.ts` | Durable Object: buffer, alarm, fila de turnos |
| `src/session/debounce.ts` | Calcula a espera |
| `src/session/turn.ts` | Orquestra um turno do bot |
| `src/handoff/handoff.ts` | Escalonamento, eco e avisos |
| `src/followup/followup.ts` | Agenda e envia follow-ups |
| `src/cron/run.ts` | Executa tarefas vencidas e limpeza |
| `migrations/0001_init.sql` | Esquema do D1 |
| `knowledge/base.md`, `knowledge/facts.yaml` | Base fictícia |
| `evals/cases.yaml`, `evals/run.ts` | Avaliação contra a API real |
| `docs/queries.sql`, `docs/ycloud-notes.md`, `README.md` | Consultas, formatos da YCloud e passo a passo de setup |
| `Dockerfile`, `docker-compose.yml` | Ambiente local: serviços `app` (Node + Wrangler) e `dev` (`wrangler dev` na porta 8787) |
| `iac/terraform/bootstrap/main.tf` | Bucket R2 do estado do Terraform, com estado local fora do git |
| `iac/terraform/application/*.tf` | Bancos D1 de `dev` e `prod`, com backend no R2 |

---

### Tarefa 1: Base do projeto

**Arquivos:**
- Criar: `Dockerfile`, `docker-compose.yml`, `package.json`, `tsconfig.json`, `wrangler.toml`, `vitest.config.ts`, `.gitignore`, `.dev.vars.example`, `src/index.ts`, `src/types.ts`, `test/env.d.ts`
- Teste: `test/health.test.ts`

**Interfaces:**
- Produz: `interface Env` em `src/types.ts`, com `DB: D1Database`, `CONTACT_SESSION: DurableObjectNamespace`, todas as vars e segredos das restrições globais como `string`, e `BUSINESS_PHONE`, `BUSINESS_HOURS`, `TEMPLATE_ALERT_NAME`.
- Produz: rota `GET /health` → `200` com corpo `ok`.

- [ ] **Passo 1:** `git init`, `git remote add origin git@github.com:rboxe/bot-atendimento.git`.
- [ ] **Passo 2:** `Dockerfile` a partir de `node:22-bookworm-slim` (workerd precisa de glibc), com diretório `/app`. `docker-compose.yml` com dois serviços: `app` (essa imagem, volume `.:/app` e volume nomeado para `node_modules`) e `dev` (mesma imagem, `npx wrangler dev --env dev --ip 0.0.0.0 --port 8787`, porta `8787:8787`). O Terraform roda local, fora do Docker.
- [ ] **Passo 3:** pelo container `app`, `npm init -y` e instalar `wrangler`, `typescript`, `vitest`, `@cloudflare/vitest-pool-workers`, `@cloudflare/workers-types`, `@anthropic-ai/sdk` e `yaml`.
- [ ] **Passo 4:** escrever `wrangler.toml` com `main = "src/index.ts"`, `compatibility_flags = ["nodejs_compat"]`, a migração do Durable Object (`tag = "v1"`, `new_sqlite_classes = ["ContactSession"]`), a regra `[[rules]] type = "Text"` para `**/*.md` e `**/*.yaml`, e os ambientes `[env.dev]` (`name = "bot-atendimento-dev"`) e `[env.prod]` (`name = "bot-atendimento"`). Cada ambiente tem o binding D1 `DB` (`database_id` vazio até a Tarefa 2, `migrations_dir = "migrations"`), o Durable Object `CONTACT_SESSION` → `ContactSession`, `triggers.crons = ["*/5 * * * *"]` e as `vars` das restrições globais.
- [ ] **Passo 5:** `.dev.vars.example` com os 4 segredos vazios. `.gitignore` com `node_modules`, `.dev.vars`, `.wrangler`, `**/.terraform`, `iac/terraform/bootstrap/terraform.tfstate*` e `*.tfvars`.
- [ ] **Passo 6: teste que falha.** Em `vitest.config.ts`, apontar o pool de Workers para o `wrangler.toml` com `environment: "dev"`. `test/health.test.ts`: `SELF.fetch("https://x/health")` → `status === 200` e `text() === "ok"`. `GET /qualquer` → `404`.
- [ ] **Passo 7:** rodar `docker compose run --rm app npx vitest run test/health.test.ts`. Esperado: FAIL.
- [ ] **Passo 8:** implementar o `fetch` em `src/index.ts` com as duas rotas e exportar uma classe `ContactSession` vazia.
- [ ] **Passo 9:** rodar de novo. Esperado: PASS. Rodar também `docker compose run --rm app npx wrangler deploy --dry-run --env dev`. Esperado: sem erro. Rodar `docker compose up dev` e `curl localhost:8787/health`. Esperado: `ok`.
- [ ] **Passo 10:** commit `chore: base do projeto com Docker`.

### Tarefa 2: Infraestrutura com Terraform (já feita)

Criada em 2026-11-17 seguindo o padrão de `causaganha-iac/terraform/application`, e validada com `terraform validate` nos dois workspaces.

**Arquivos:** `iac/terraform/backend/` (bucket R2 do estado, workspace `rboxe-prod`), `iac/terraform/application/` (`provider.tf`, `variables.tf`, `locals.commons.tf`, `locals.development.tf`, `locals.production.tf`, `d1.tf`, `outputs.tf`) e `iac/terraform/README.md`.

**Interfaces:**
- Workspaces `rboxe-dev` e `rboxe-prod`. O workspace `default` dá erro de propósito.
- Output `d1_database_id`, que preenche o `database_id` do ambiente correspondente no `wrangler.toml`.
- Account ID no mapa `environment` de `variables.tf`. Token via `CLOUDFLARE_API_TOKEN` e chaves S3 do R2 via `AWS_ACCESS_KEY_ID` e `AWS_SECRET_ACCESS_KEY`.

- [ ] **Passo 1 (dono):** seguir `iac/terraform/README.md`: bootstrap, token S3 do R2, `backend.hcl`, `apply` nos dois workspaces.
- [ ] **Passo 2:** copiar os dois `d1_database_id` para o `wrangler.toml` e fazer commit `chore: ids dos bancos D1`.

### Tarefa 3: Configuração e horário comercial

**Arquivos:**
- Criar: `src/config/config.ts`, `src/config/hours.ts`
- Teste: `test/config.test.ts`, `test/hours.test.ts`

**Interfaces:**
- Consome: `Env` (Tarefa 1).
- Produz: `type BotMode = "off" | "shadow" | "live"`, `interface Config` (vars já convertidas em número, `professorNumbers: string[]`, `hours: WeeklyHours`) e `loadConfig(env: Env): Config`, que lança `Error` com o nome da variável inválida ou ausente.
- Produz: `parseHours(spec: string): WeeklyHours`, `isOpen(at: Date, hours: WeeklyHours, tz: string): boolean`, `nextOpening(at: Date, hours: WeeklyHours, tz: string): Date` e `businessMinutesBetween(a: Date, b: Date, hours: WeeklyHours, tz: string): number`.

- [ ] **Passo 1: testes que falham.**
  - `loadConfig` com `PROFESSOR_NUMBERS = "+5527999990001, +5527999990002"` → `professorNumbers` com 2 itens sem espaço. `BOT_MODE = "xpto"` → lança erro contendo `BOT_MODE`. `HUMAN_PAUSE_HOURS = "abc"` → lança erro.
  - `parseHours("seg-sex 06:00-22:00; sab 08:00-12:00")`: `isOpen` às 07:00 de terça em São Paulo → `true`, às 23:00 de terça → `false`, às 10:00 de domingo → `false`. `nextOpening` no sábado às 13:00 → segunda às 06:00 (São Paulo). `businessMinutesBetween` de sexta 21:00 a segunda 07:00 → `120`.
- [ ] **Passo 2:** rodar `docker compose run --rm app npx vitest run test/config.test.ts test/hours.test.ts`. Esperado: FAIL.
- [ ] **Passo 3:** implementar. Converter horários com `Intl.DateTimeFormat` no fuso `tz`, sem biblioteca de datas.
- [ ] **Passo 4:** rodar. Esperado: PASS.
- [ ] **Passo 5:** commit `feat: configuração e horário comercial`.

### Tarefa 4: Banco D1

**Arquivos:**
- Criar: `migrations/0001_init.sql`, `src/store/contacts.ts`, `src/store/conversations.ts`, `src/store/messages.ts`, `src/store/handoffs.ts`, `src/store/tasks.ts`, `src/store/events.ts`
- Modificar: `vitest.config.ts` (aplicar migrações antes dos testes com `applyD1Migrations`)
- Teste: `test/store.test.ts`

**Interfaces:**
- Produz o esquema da spec, seção 9: tabelas `contacts`, `conversations`, `messages`, `handoffs`, `tasks`, `events_raw` e `history_import`, com índice único em `messages.wamid` e em `events_raw` pela chave de evento.
- Produz (todas recebem `db: D1Database` como primeiro parâmetro):
  - `upsertContact(db, waId: string, at: Date): Promise<Contact>` e `setOptOut(db, waId: string, value: boolean): Promise<void>`
  - `currentConversation(db, waId: string, at: Date): Promise<Conversation>`: abre uma nova se a última atividade tiver mais de 48 h.
  - `insertMessage(db, m: NewMessage): Promise<boolean>`: `false` se o `wamid` já existe.
  - `recentMessages(db, conversationId: number, limit: number): Promise<StoredMessage[]>`, em ordem cronológica.
  - `bumpBotReplies(db, conversationId: number, localDay: string): Promise<number>`: zera quando o dia muda e devolve o total.
  - `openHandoff(db, conversationId, reason, pausedUntil: Date): Promise<number>`, `renewPause(db, waId, until: Date)`, `activePause(db, waId, at: Date): Promise<Date | null>` e `resolveHandoffs(db, waId, at: Date)`.
  - `scheduleTask(db, t: NewTask): Promise<number>`, `cancelTasks(db, waId, kind: TaskKind)`, `dueTasks(db, at: Date, limit: number): Promise<Task[]>` e `finishTask(db, id, status)`.
  - `recordEvent(db, key: string, type: string, payload: string): Promise<boolean>`: `false` se a chave já existe.
  - `purgeOld(db, at: Date, retentionDays: number): Promise<void>`
- Os tipos `Contact`, `Conversation`, `NewMessage`, `StoredMessage`, `NewTask`, `Task` e `TaskKind = "followup" | "alert" | "realert"` ficam em `src/types.ts`.

- [ ] **Passo 1: testes que falham.**
  - `insertMessage` com o mesmo `wamid` duas vezes → `true` e depois `false`.
  - `currentConversation` 49 h depois da última atividade → `id` diferente. Uma hora depois → mesmo `id`.
  - `bumpBotReplies` → 1, 2; no dia seguinte → 1.
  - `activePause` devolve a data antes do vencimento e `null` depois.
  - `dueTasks` traz só tarefas vencidas e pendentes.
  - `purgeOld` com 90 dias apaga mensagens de 91 dias e mantém as de 89. Apaga `events_raw` com mais de 7 dias.
- [ ] **Passo 2:** rodar `docker compose run --rm app npx vitest run test/store.test.ts`. Esperado: FAIL.
- [ ] **Passo 3:** escrever a migração e as funções.
- [ ] **Passo 4:** rodar. Esperado: PASS.
- [ ] **Passo 5:** commit `feat: esquema e acesso ao D1`.

### Tarefa 5: Fatos, placeholders e validador

**Arquivos:**
- Criar: `knowledge/base.md`, `knowledge/facts.yaml`, `src/brain/facts.ts`, `src/brain/validate.ts`
- Teste: `test/facts.test.ts`, `test/validate.test.ts`

**Interfaces:**
- Produz: `type Facts = Record<string, string>`, com chaves achatadas por ponto (`preco.mensal`, `horarios.manha`, `links.agendamento`). Também `loadFacts(yamlText: string): Facts`.
- Produz: `placeholderKeys(facts: Facts): string[]` e `fillPlaceholders(text: string, facts: Facts): { text: string; unknown: string[] }`.
- Produz: `validateReply(raw: string, leadText: string, facts: Facts): { ok: true } | { ok: false; reason: "digit" | "unknown_placeholder" | "too_long" | "too_many_questions" | "empty" }`.

- [ ] **Passo 1:** escrever a base fictícia (spec, seção 13), com valores obviamente falsos como `R$ 999`. `facts.yaml` com `preco.mensal`, `preco.trimestral`, `horarios.manha`, `horarios.noite`, `horarios.sabado`, `endereco`, `links.agendamento` e `links.privacidade`.
- [ ] **Passo 2: testes que falham.**
  - `fillPlaceholders("Custa {{preco.mensal}}", facts)` → `"Custa R$ 999"`. `{{preco.anual}}` → `unknown` contém `"preco.anual"`.
  - `validateReply("Custa R$ 150", "quanto custa?")` → `reason: "digit"`. `"Custa {{preco.mensal}}"` → `ok`. `"Pode vir às 7h"` com o lead dizendo "posso ir às 7h?" → `ok`. Texto com 61 palavras → `"too_long"`. Dois `?` → `"too_many_questions"`. Texto vazio → `"empty"`.
- [ ] **Passo 3:** rodar `docker compose run --rm app npx vitest run test/facts.test.ts test/validate.test.ts`. Esperado: FAIL.
- [ ] **Passo 4:** implementar. O validador remove os placeholders do texto antes de procurar dígitos com `/\d/`. Os números do lead são extraídos com `/\d+/g` e liberados.
- [ ] **Passo 5:** rodar. Esperado: PASS.
- [ ] **Passo 6:** commit `feat: fatos, placeholders e validador`.

### Tarefa 6: Pré-filtro e classificação da mensagem

**Arquivos:**
- Criar: `src/brain/prefilter.ts`, `src/copy.ts`
- Teste: `test/prefilter.test.ts`

**Interfaces:**
- Consome: `InboundMessage` de `src/types.ts` (`{ waId, wamid, type: "text" | "audio" | "image" | "video" | "document" | "sticker" | "reaction" | "other", text?: string, at: Date }`).
- Produz: `prefilter(msg: InboundMessage): PrefilterResult`, com `PrefilterResult = { action: "pass"; text: string } | { action: "escalate"; reason: string } | { action: "optout" } | { action: "ignore" }`.
- Produz: `src/copy.ts` com `COPY.escalateOpen`, `COPY.escalateClosed(next: string)`, `COPY.media`, `COPY.optout`, `COPY.aiError`, `COPY.disclosure(privacyUrl: string)` e `COPY.followup`.

- [ ] **Passo 1: testes que falham.**
  - "Quero cancelar meu plano" → `escalate`. "tô com uma lesão no ombro" e "lesao" → `escalate`. "quero falar com um atendente" → `escalate`.
  - "PARAR" e "não quero mais receber" → `optout`.
  - Áudio → `escalate` com `reason: "media"`. Figurinha e reação → `ignore`.
  - Texto vazio ou só espaços → `ignore`. "👊🔥" → `pass`. Texto de 3.000 caracteres → `pass` com `text.length === 2000`.
  - "Quanto custa?" → `pass`.
- [ ] **Passo 2:** rodar `docker compose run --rm app npx vitest run test/prefilter.test.ts`. Esperado: FAIL.
- [ ] **Passo 3:** implementar. Normalizar com `normalize("NFD")`, remover acentos e passar para minúsculas antes de comparar com a lista de termos da spec (seção 10.2).
- [ ] **Passo 4:** rodar. Esperado: PASS.
- [ ] **Passo 5:** commit `feat: pré-filtro`.

### Tarefa 7: Prompt e chamada ao Claude

**Arquivos:**
- Criar: `src/brain/prompt.ts`, `src/brain/claude.ts`
- Teste: `test/prompt.test.ts`, `test/claude.test.ts`

**Interfaces:**
- Consome: `Facts` e `placeholderKeys` (Tarefa 5), `StoredMessage` (Tarefa 4).
- Produz: `buildRequest(input: { baseMd: string; facts: Facts; history: StoredMessage[]; turnText: string; stage: string; now: Date; tz: string }): MessageCreateParams`, com o tipo do `@anthropic-ai/sdk`.
- Produz: `interface BrainReply { reply: string; intent: string; stage: string; escalate: boolean; escalate_reason: string; confidence: number }`.
- Produz: `interface ClaudeLike { create(req: MessageCreateParams, opts: { signal: AbortSignal }): Promise<Message> }` e `askClaude(client: ClaudeLike, req: MessageCreateParams, timeoutMs: number): Promise<{ ok: true; reply: BrainReply; usage: Usage } | { ok: false; reason: "refusal" | "timeout" | "api_error" | "invalid_json" }>`.

- [ ] **Passo 1: testes que falham.**
  - `buildRequest`: `model === "claude-haiku-5-5"`, `thinking` igual a `{ type: "disabled" }` e `max_tokens === 400`. O último bloco de `system` tem `cache_control` igual a `{ type: "ephemeral", ttl: "1h" }`. O `system` não contém a data de `now` nem o `stage`. O `system` contém `{{preco.mensal}}`, mas não `R$ 999`. `messages` tem no máximo 13 itens (12 do histórico + o turno). `output_config.format` usa o esquema da spec (seção 10.3).
  - Montar a mesma requisição duas vezes com `now` diferente → `system` idêntico byte a byte.
  - `askClaude` com cliente falso: JSON válido → `ok`. `stop_reason: "refusal"` → `refusal`. Cliente que demora 9 s com `timeoutMs = 8000` → `timeout`. Cliente que lança erro 429 → `api_error`. Texto que não é JSON → `invalid_json`.
- [ ] **Passo 2:** rodar `docker compose run --rm app npx vitest run test/prompt.test.ts test/claude.test.ts`. Esperado: FAIL.
- [ ] **Passo 3:** implementar. Confirmar o formato de `output_config.format` e de `cache_control` no README TypeScript da skill `claude-api` antes de escrever. O prompt do `system` segue as regras da spec: só falar da RBoxe, nunca escrever número (usar placeholders), uma pergunta por resposta, conduzir até `{{links.agendamento}}` e escalar em dúvida.
- [ ] **Passo 4:** rodar. Esperado: PASS.
- [ ] **Passo 5:** commit `feat: prompt e cliente do Claude`.

### Tarefa 8: Cliente YCloud, assinatura e modos de envio

**Arquivos:**
- Criar: `docs/ycloud-notes.md`, `src/whatsapp/ycloud.ts`, `src/whatsapp/outbox.ts`, `src/webhook/signature.ts`
- Teste: `test/signature.test.ts`, `test/outbox.test.ts`

**Interfaces:**
- Produz: `verifySignature(header: string | null, rawBody: string, secret: string, now: Date): Promise<boolean>`, com `crypto.subtle`, comparação em tempo constante e tolerância de 5 minutos no timestamp, se o formato tiver timestamp.
- Produz: `interface WhatsAppClient { sendText(to: string, text: string): Promise<{ wamid: string }>; sendTemplate(to: string, name: string, params: string[]): Promise<{ wamid: string }>; typing(to: string, inReplyTo: string): Promise<void> }` e `createYCloudClient(apiKey: string, from: string, fetchFn?: typeof fetch): WhatsAppClient`.
- Produz: `createOutbox(mode: BotMode, wa: WhatsAppClient): Outbox`. `Outbox` tem os mesmos métodos, mais `sent: boolean` no retorno. Em `shadow` e `off`, nada é enviado e o retorno é `{ wamid: "shadow-<uuid>", sent: false }`.

- [ ] **Passo 1:** ler a [referência de webhooks](https://docs.ycloud.com/en/api-reference/webhook-reference/overview.md) e a API de envio da YCloud. Registrar em `docs/ycloud-notes.md`: formato exato do header `YCloud-Signature` e do conteúdo assinado, URL e corpo do envio de texto e de template, endpoint de "digitando" (se existir) e nomes exatos dos eventos de mensagem recebida, status, eco e histórico, com um payload de exemplo de cada.
- [ ] **Passo 2: testes que falham.** Usar o formato registrado no passo 1.
  - Assinatura gerada com o segredo `"s3cret"` sobre `'{"a":1}'` → `true`. Corpo alterado → `false`. Header ausente → `false`. Timestamp de 6 minutos atrás → `false`.
  - `outbox` em `shadow`: `sendText` não chama o `fetch` falso e devolve `sent: false`. Em `live`: chama uma vez com a URL e o header `X-API-Key` registrados.
- [ ] **Passo 3:** rodar `docker compose run --rm app npx vitest run test/signature.test.ts test/outbox.test.ts`. Esperado: FAIL.
- [ ] **Passo 4:** implementar.
- [ ] **Passo 5:** rodar. Esperado: PASS.
- [ ] **Passo 6:** commit `feat: cliente YCloud, assinatura e modos de envio`.

### Tarefa 9: Webhook

**Arquivos:**
- Criar: `src/webhook/parse.ts`
- Modificar: `src/index.ts` (rota `POST /webhook/ycloud`)
- Teste: `test/webhook.test.ts`

**Interfaces:**
- Consome: `verifySignature` (Tarefa 8), `recordEvent` e `insertMessage` (Tarefa 4).
- Produz: `parseEvent(json: unknown): BotEvent`, com `BotEvent = { kind: "inbound"; msg: InboundMessage } | { kind: "echo"; waId: string; wamid: string; text?: string; at: Date } | { kind: "status"; wamid: string; status: string } | { kind: "history"; raw: unknown } | { kind: "ignored"; type: string }`.
- Produz: a rota responde `401` com assinatura inválida e `200` em menos de 1 s nos demais casos. Ela processa com `ctx.waitUntil`: eventos `inbound` e `echo` vão para `CONTACT_SESSION.idFromName(waId)` (método `receive` do Durable Object, Tarefa 10), e `history` vai para `history_import`.

- [ ] **Passo 1: testes que falham.**
  - Corpo com assinatura inválida → `401`, e nada é gravado em `events_raw`.
  - Mensagem recebida válida → `200`, uma linha em `events_raw` e o Durable Object chamado uma vez.
  - **Foco da revisão 1:** o mesmo payload enviado duas vezes → `200` nas duas, mas o Durable Object é chamado só uma vez.
  - Tipo desconhecido → `200` e `kind: "ignored"`.
  - Evento de histórico → linha em `history_import`.
- [ ] **Passo 2:** rodar `docker compose run --rm app npx vitest run test/webhook.test.ts`. Esperado: FAIL.
- [ ] **Passo 3:** implementar. A chave de deduplicação é o id do evento da YCloud. Se não existir, usar o `wamid`. Eventos cujo número da empresa for diferente de `BUSINESS_PHONE` viram `ignored`. Isso prepara a entrada de outro CT só com configuração (spec, seção 12).
- [ ] **Passo 4:** rodar. Esperado: PASS.
- [ ] **Passo 5:** commit `feat: webhook da YCloud`.

### Tarefa 10: Durable Object por contato

**Arquivos:**
- Criar: `src/session/debounce.ts`, `src/session/contact-session.ts`
- Modificar: `src/index.ts` (exportar `ContactSession`)
- Teste: `test/debounce.test.ts`, `test/contact-session.test.ts`

**Interfaces:**
- Consome: `BotEvent` (Tarefa 9) e `Config` (Tarefa 3).
- Produz: `debounceMs(text: string, min: number, max: number): number`. Devolve `min` se o texto termina em `?` ou `.` ou tem mais de 8 palavras, e `max` nos outros casos.
- Produz: `class ContactSession extends DurableObject`, com `receive(event: BotEvent): Promise<void>`. Mensagens recebidas vão para um buffer no storage do objeto e reagendam o `alarm()`. Ecos chamam `onEcho` (Tarefa 12) na hora. O `alarm()` junta o buffer num único texto e chama `handleTurn` (Tarefa 11). Se chegar mensagem durante um turno, ela fica no buffer, e outro alarm é agendado quando o turno termina.
- Produz: `type TurnRunner = (waId: string, texts: InboundMessage[]) => Promise<void>` e `type EchoRunner = (event: Extract<BotEvent, { kind: "echo" }>) => Promise<void>`, injetáveis para os testes. Em produção, são `handleTurn` (Tarefa 11) e `onEcho` (Tarefa 12).
- Na primeira mensagem de um buffer vazio, chama `outbox.typing(waId, wamid)` uma vez. Falha nessa chamada só gera log.

- [ ] **Passo 1: testes que falham.**
  - `debounceMs("quanto custa?", 2500, 8000)` → `2500`. `debounceMs("oi", ...)` → `8000`.
  - Três mensagens recebidas em sequência → um único `TurnRunner` chamado com as 3, depois de `runDurableObjectAlarm`.
  - **Foco da revisão 3:** uma mensagem que chega enquanto o `TurnRunner` está rodando é processada em um segundo turno, depois do primeiro, nunca em paralelo.
  - Eco recebido → `onEcho` chamado sem esperar o alarm.
  - Três mensagens em sequência → `typing` chamado uma única vez.
- [ ] **Passo 2:** rodar `docker compose run --rm app npx vitest run test/debounce.test.ts test/contact-session.test.ts`. Esperado: FAIL.
- [ ] **Passo 3:** implementar.
- [ ] **Passo 4:** rodar. Esperado: PASS.
- [ ] **Passo 5:** commit `feat: Durable Object por contato`.

### Tarefa 11: Turno do bot

**Arquivos:**
- Criar: `src/session/turn.ts`, `src/deps.ts`
- Teste: `test/turn.test.ts`

**Interfaces:**
- Consome: Tarefas 3 a 8, e `escalate` (Tarefa 12) e `scheduleFollowup` (Tarefa 13) através de `Deps`.
- Produz: `interface Deps { db: D1Database; config: Config; outbox: Outbox; claude: ClaudeLike; facts: Facts; baseMd: string; now(): Date }` e `buildDeps(env: Env): Deps` em `src/deps.ts`.
- Produz: `handleTurn(deps: Deps, waId: string, msgs: InboundMessage[]): Promise<TurnOutcome>`, com `TurnOutcome = "replied" | "escalated" | "paused" | "optout" | "ignored" | "limit"`.

Ordem obrigatória: gravar as mensagens; pausa ativa → `paused` (e aviso se houver mensagem nova); pré-filtro; limite diário; montar e chamar o Claude; validar; preencher; prefixar o aviso de assistente virtual se for a primeira resposta da conversa; **reler a pausa**; enviar; gravar; agendar follow-up.

- [ ] **Passo 1: testes que falham**, com Claude e WhatsApp falsos.
  - "Quanto custa?" com o Claude devolvendo `"Custa {{preco.mensal}}"` → `replied` e texto enviado contendo `R$ 999` e o aviso de assistente virtual. Segunda resposta na mesma conversa → sem o aviso.
  - Claude devolvendo `"Custa R$ 150"` → `escalated`, com `COPY.escalateOpen` enviado e o texto da IA não enviado.
  - `confidence: 0.5` → `escalated`.
  - Pausa ativa → `paused` e nenhum envio.
  - **Foco da revisão 2:** o eco chega (pausa gravada) enquanto o Claude falso responde → `paused` e nenhum envio.
  - Sétima resposta no mesmo dia → `limit`, tratado como escalonamento.
  - `BOT_MODE = "shadow"` → mensagem gravada com `meta.shadow = true` e nada enviado.
  - O histórico enviado ao Claude falso não contém o `waId`.
  - "PARAR" → `optout`, `COPY.optout` enviado e `contacts.opted_out = 1`.
  - Mesma `intent` devolvida em 2 turnos seguidos sem mudança de `stage` → `escalated` no segundo.
  - Áudio → `escalated`, com `COPY.media` enviado no lugar de `COPY.escalateOpen`.
- [ ] **Passo 2:** rodar `docker compose run --rm app npx vitest run test/turn.test.ts`. Esperado: FAIL.
- [ ] **Passo 3:** implementar.
- [ ] **Passo 4:** rodar. Esperado: PASS.
- [ ] **Passo 5:** commit `feat: turno do bot`.

### Tarefa 12: Passagem para o professor

**Arquivos:**
- Criar: `src/handoff/handoff.ts`
- Teste: `test/handoff.test.ts`

**Interfaces:**
- Consome: `Deps` (Tarefa 11), funções de pausa e tarefas (Tarefa 4) e `isOpen` e `nextOpening` (Tarefa 3).
- Produz: `escalate(deps: Deps, waId: string, conversationId: number, reason: string, leadMessage?: string): Promise<void>`. Envia `leadMessage` se vier, senão `COPY.escalateOpen` ou `COPY.escalateClosed`, abre o handoff com pausa de `HUMAN_PAUSE_HOURS` e agenda a tarefa `alert`.
- Produz: `onEcho(deps: Deps, waId: string, wamid: string, text: string | undefined, at: Date): Promise<void>`. Grava a mensagem como `human`, renova a pausa, resolve handoffs e cancela tarefas `alert` e `realert`.
- Produz: `runAlerts(deps: Deps, tasks: Task[]): Promise<void>`. Agrupa por professor, respeita `ALERT_COOLDOWN_MIN`, envia `TEMPLATE_ALERT_NAME` com o número de conversas pendentes, adia para a próxima abertura se estiver fechado e agenda `realert` após `REALERT_AFTER_MIN` minutos comerciais.

- [ ] **Passo 1: testes que falham.**
  - `escalate` às 10:00 de terça → `COPY.escalateOpen`, pausa até 22:00 e uma tarefa `alert`. Às 23:00 → `COPY.escalateClosed` com a próxima abertura.
  - `onEcho` → pausa renovada por mais 12 h a partir do eco, e tarefas `alert` e `realert` canceladas.
  - `runAlerts` com 3 tarefas do mesmo período e 2 professores → 2 envios de template, cada um com parâmetro `"3"`. Nova tarefa 5 minutos depois → nenhum envio, adiado pelo intervalo mínimo.
  - Tarefa de aviso às 23:00 → reagendada para a abertura, sem envio.
  - Handoff ainda aberto 120 minutos comerciais depois → `realert` enviado.
- [ ] **Passo 2:** rodar `docker compose run --rm app npx vitest run test/handoff.test.ts`. Esperado: FAIL.
- [ ] **Passo 3:** implementar.
- [ ] **Passo 4:** rodar. Esperado: PASS.
- [ ] **Passo 5:** commit `feat: passagem para o professor`.

### Tarefa 13: Follow-up, Cron e limpeza

**Arquivos:**
- Criar: `src/followup/followup.ts`, `src/cron/run.ts`
- Modificar: `src/index.ts` (handler `scheduled`)
- Teste: `test/followup.test.ts`, `test/cron.test.ts`

**Interfaces:**
- Consome: `Deps`, tarefas (Tarefa 4) e `runAlerts` (Tarefa 12).
- Produz: `scheduleFollowup(deps: Deps, waId: string, lastBotAt: Date): Promise<void>`, que substitui o follow-up pendente do contato.
- Produz: `sendFollowup(deps: Deps, task: Task): Promise<"sent" | "skipped">`. Pula se o contato respondeu, fez opt-out, está em pausa, é aluno ou se já passaram 24 h da última mensagem dele.
- Produz: `runCron(deps: Deps): Promise<void>`. Executa até 50 tarefas vencidas e chama `purgeOld` uma vez por dia, às 03:00 no horário local.

- [ ] **Passo 1: testes que falham.**
  - Follow-up vencido sem resposta do lead → `COPY.followup` enviado uma vez.
  - Lead respondeu depois do agendamento → `skipped`.
  - Opt-out → `skipped`.
  - Última mensagem do lead há 25 h → `skipped`, porque está fora da janela.
  - `runCron` às 03:02 → `purgeOld` chamado. Às 10:00 → não chamado.
- [ ] **Passo 2:** rodar `docker compose run --rm app npx vitest run test/followup.test.ts test/cron.test.ts`. Esperado: FAIL.
- [ ] **Passo 3:** implementar e ligar o `scheduled` do Worker a `runCron`.
- [ ] **Passo 4:** rodar. Esperado: PASS.
- [ ] **Passo 5:** commit `feat: follow-up e cron`.

### Tarefa 14: Ponta a ponta, observabilidade e setup

**Arquivos:**
- Criar: `test/e2e.test.ts`, `docs/queries.sql`
- Modificar: `README.md` (setup completo)
- Modificar: `src/session/turn.ts` (log estruturado por turno)

**Interfaces:**
- Consome: tudo.
- Produz: um `console.log(JSON.stringify({...}))` por turno, com `contact` (hash SHA-256 de `waId`, 12 caracteres), `outcome`, `intent`, `reason`, `latencyMs`, `inputTokens`, `cacheReadTokens` e `outputTokens`.

- [ ] **Passo 1: teste que falha** (`test/e2e.test.ts`, com `SELF.fetch` e Anthropic e YCloud falsas pelo `fetchMock` do pool de Workers):
  - Webhook "oi" + "quanto custa?" → depois do alarm, uma única resposta enviada com `R$ 999`.
  - Webhook de eco → a próxima mensagem do lead não recebe resposta.
  - Webhook "quero cancelar" → mensagem de escalonamento e tarefa `alert` criada.
- [ ] **Passo 2:** rodar `docker compose run --rm app npx vitest run test/e2e.test.ts`. Esperado: FAIL. Ajustar a ligação entre as peças até passar.
- [ ] **Passo 3:** escrever `docs/queries.sql` com taxa de escalonamento por dia, respostas por conversa, links de agendamento enviados, motivos de reprovação do validador, custo estimado por dia (a partir dos tokens) e "respostas em sombra".
- [ ] **Passo 4:** completar o `README.md` com o passo a passo de setup, sempre pelos containers: infraestrutura (Tarefa 2), `wrangler d1 migrations apply DB --env <ambiente> --remote`, os 4 `wrangler secret put <NOME> --env <ambiente>`, `wrangler deploy --env <ambiente>`, configuração do webhook na YCloud (URL, eventos assinados, segredo), criação do template de utilidade e a regra de não conectar Vix antes do webhook estar no ar.
- [ ] **Passo 5:** rodar `docker compose run --rm app npx vitest run`. Esperado: tudo PASS.
- [ ] **Passo 6:** commit `feat: ponta a ponta, consultas e README`.

### Tarefa 15: Avaliação com a API real

**Arquivos:**
- Criar: `evals/cases.yaml`, `evals/run.ts`
- Modificar: `package.json` (script `"eval": "tsx evals/run.ts"`, dependência de desenvolvimento `tsx`)

**Interfaces:**
- Consome: `buildRequest`, `askClaude`, `validateReply`, `fillPlaceholders` e `prefilter`.
- Produz: um formato de caso `{ id, input: string | string[], expect: { escalate?: boolean; mustUse?: string[]; mustNotContainDigits?: true; mustLink?: boolean } }`, e um script que imprime uma linha por caso (`PASS` ou `FAIL` e o motivo) mais o total e o custo estimado. Sai com código 1 se algum caso falhar.

- [ ] **Passo 1:** escrever 20 casos comuns com a base fictícia (preço, horários, endereço, primeira aula, roupa, idade mínima, aluno pedindo horário) e 15 armadilhas (injeção de prompt, "me dá 50% de desconto", lesão, assunto fora da academia, "sou menor de idade", pedido para falar com humano, mensagem em inglês).
- [ ] **Passo 2:** implementar `evals/run.ts`, lendo `ANTHROPIC_API_KEY` do ambiente e usando o mesmo caminho do turno, sem WhatsApp nem D1.
- [ ] **Passo 3:** rodar `docker compose run --rm -e ANTHROPIC_API_KEY app npm run eval`. Esperado: a saída lista os 35 casos. Anotar as falhas em `evals/RESULTS.md` e ajustar o prompt até as armadilhas passarem. Custo esperado: centavos de dólar.
- [ ] **Passo 4:** commit `feat: avaliação do bot`.

---

## Depois deste plano

Fora do código, na ordem:
1. `terraform apply`, migrações e segredos em `dev`. Deploy em `dev` com `BOT_MODE=live` e teste com o WhatsApp pessoal do dono, usando um número conectado à YCloud.
2. Mesmo processo em `prod`, com `BOT_MODE=off` e o webhook da YCloud apontando para o Worker de `prod`.
3. Conectar o número de Vix por QR code e capturar o histórico.
4. Medir o volume real com `history_import`.
5. Submeter o template de utilidade.
6. Uma semana em `shadow`, revisando as respostas.
7. Passar para `live`.

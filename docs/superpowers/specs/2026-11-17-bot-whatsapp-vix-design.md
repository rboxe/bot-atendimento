# Spec técnica: bot de WhatsApp da RBoxe (Vix)

Data: 2026-11-17
Arquitetura e custos: https://claude.ai/artifact/4gyKwGkrCHvFt8ec3ntQHJ

Itens marcados como **(decisão do Claude)** não foram discutidos com o dono e podem ser revistos. O resto foi decidido na conversa de brainstorm.

## 1. Intenção

A RBoxe recebe cerca de 30 conversas por dia no WhatsApp Business de Vix, entre leads e alunos. Hoje elas dependem de um professor livre para responder, e algumas esperam até 2 dias. As perguntas se repetem: preço, horários, localização e como agendar a aula experimental.

O bot deve responder na hora, com informações corretas e no mesmo padrão, conduzindo o lead até o link de agendamento. O que fugir do padrão vai para um professor, que responde pelo próprio app do WhatsApp Business no mesmo número.

## 2. Objetivos

- Responder leads e alunos em tempo real, em cerca de 4 a 10 segundos.
- Usar só informações da base de conhecimento. Preços e horários nunca são inventados.
- Conduzir o lead até o link de agendamento da aula experimental.
- Passar para um professor o que fugir do padrão, avisando no WhatsApp pessoal dele.
- Parar de responder quando um professor assume a conversa pelo app.
- Fazer follow-up com quem parou de responder, dentro das regras da Meta.
- Custar no máximo R$ 250/mês em Vix, com teto de R$ 500/mês para os 2 CTs.

## 3. Fora do escopo

- Integração com o NextFit. O bot só envia o link de agendamento.
- O número de Vila Velha (VV). O código deve permitir adicioná-lo depois só com configuração (seção 12), mas a implementação é só para Vix.
- Painel ou caixa de entrada própria. O app do WhatsApp Business é a fila.
- Transcrição de áudio. Não há conta OpenAI.
- Cobrança de mensalidade, cancelamento e qualquer tema de saúde ou lesão. Esses vão para o professor.

## 4. Falhas mesmo que funcione

- O bot inventar ou errar preço, horário ou promessa.
- O bot responder por cima de um professor que já está atendendo.
- Bloqueio ou restrição do número por violar política da Meta.
- Custo passar da meta por loop, excesso de mensagens ou abuso.
- Soar como URA ou mandar várias mensagens seguidas.

## 5. Restrições

- **Canal oficial:** WhatsApp Cloud API via YCloud (plano Free), com o número em coexistência. Nada de API não oficial.
- **Infraestrutura:** Cloudflare Workers Paid (US$ 5/mês), com Worker, Durable Objects, D1 e Cron Triggers.
- **IA:** Claude Haiku 5.5 (`claude-haiku-5-5`) pela API da Anthropic, chamado com o SDK oficial `@anthropic-ai/sdk`.
- **Política da Meta:** o bot fala só sobre a RBoxe. Mensagem livre só nas 24 horas após a última mensagem do contato. Depois disso, só template. Caminho claro para um humano.
- **Política da Anthropic:** o bot avisa que é assistente virtual no início de cada sessão.
- **LGPD:** enviar à IA só o texto da conversa, sem o telefone. Não pedir nem guardar dados de saúde ou número de cartão.
- **Um único repositório git:** `git@github.com:rboxe/bot-atendimento.git`.
- **Linguagem:** TypeScript.
- **Infraestrutura como código:** o Terraform (provider `cloudflare/cloudflare` 5.x) cria só a infraestrutura: o bucket R2 do estado e o banco D1 de produção. Código, configuração do Worker, Durable Objects, Cron, variáveis, migrações SQL e segredos ficam com a CLI da Cloudflare (`wrangler`). Os segredos nunca entram no Terraform, porque ficariam em texto puro no estado.
- **Testes:** automatizados rodam local com Node e Vitest, sem Docker. Testes reais são feitos com deploy no Worker de produção, protegido por `BOT_MODE` e pela lista `ALLOWED_NUMBERS`.

## 6. Visão geral

```text
Lead ⇄ WhatsApp (número de Vix, coexistência) ⇄ YCloud
                                                  │ webhook (assinado)
                                                  ▼
                                    Worker (fetch handler)
                                      │ valida assinatura, grava evento
                                      ▼
                         Durable Object por contato (ContactSession)
                           │ junta mensagens (alarm), serializa
                           ├──► D1 (estado, histórico, fila de tarefas)
                           ├──► Anthropic (Haiku 5.5, saída JSON)
                           └──► YCloud (envia resposta ou aviso)

Cron (a cada 5 min) ──► follow-ups, reavisos, limpeza
Professor responde no app ──► eco (whatsapp.smb.message.echoes) ──► pausa o bot
```

## 7. Estrutura do repositório **(decisão do Claude)**

```text
bot-atendimento/
  src/
    index.ts             # fetch + scheduled handlers do Worker
    webhook/             # verificação de assinatura e roteamento de eventos
    session/             # Durable Object ContactSession
    brain/               # prompt, chamada ao Claude, schema, base de conhecimento
    whatsapp/            # cliente YCloud (envio, templates, digitando)
    handoff/             # pausa, avisos ao professor
    followup/            # agendamento e envio de follow-ups
    store/               # acesso ao D1
    config.ts            # leitura e validação de vars e secrets
  knowledge/
    base.md              # texto da academia, com preços, horários e links (fictício até a base real chegar)
  migrations/            # SQL do D1
  evals/
    cases.yaml           # perguntas reais com asserções
    run.ts               # roda os casos contra a API de verdade
  test/                  # testes unitários e de integração (Vitest)
  iac/terraform/
    bootstrap/           # cria o bucket R2 do estado do Terraform (estado local)
    application/         # banco D1 por workspace (dev e prod), estado no R2
  docs/
  Dockerfile             # Node LTS + Wrangler, para desenvolvimento e testes
  docker-compose.yml     # serviços dev (wrangler dev), test e terraform
  wrangler.toml          # ambientes [env.dev] e [env.prod]
  .dev.vars.example
```

TypeScript com `strict`. Testes com Vitest e `@cloudflare/vitest-pool-workers` **(decisão do Claude)**.

## 8. Configuração

Tudo que muda por ambiente ou por CT fica fora do código.

### Secrets (`wrangler secret put`; local em `.dev.vars`, fora do git)

| Nome | Conteúdo |
|---|---|
| `ANTHROPIC_API_KEY` | Chave da API da Anthropic |
| `YCLOUD_API_KEY` | Chave da API da YCloud |
| `YCLOUD_WEBHOOK_SECRET` | Segredo para validar `YCloud-Signature` |
| `PROFESSOR_NUMBERS` | Números dos professores, separados por vírgula, em formato E.164 |

### Vars (`wrangler.toml`, `[vars]`)

| Nome | Valor inicial | Função |
|---|---|---|
| `BOT_MODE` | `off` | `off`, `shadow` ou `live` (seção 11) |
| `ALLOWED_NUMBERS` | vazio | Números E.164 separados por vírgula. Se preenchida, o bot só processa esses contatos. Vazia significa todos |
| `BUSINESS_PHONE` | número de Vix | Remetente das mensagens |
| `TIMEZONE` | `America/Sao_Paulo` | Dia local do limite de respostas e horário da limpeza diária |
| `HUMAN_PAUSE_HOURS` | `2` | Pausa renovada a cada resposta do professor pelo app (eco) |
| `MAX_BOT_REPLIES_PER_DAY` | `30` | Limite por contato antes de escalar (era 6; decisão do dono em 2026-12-03) |
| `DEBOUNCE_MIN_MS` / `DEBOUNCE_MAX_MS` | `35000` / `35000` | Espera para juntar mensagens (35 s; era 45 s, decisão do dono em 2026-12-18) |
| `ESCALATION_CLOSE_HOURS` | `24` | Escalação aberta é fechada depois disso (substitui o reaviso, decisão do dono em 2026-12-17) |
| `FOLLOWUP_AFTER_HOURS` | `20` | Follow-up dentro da janela |
| `TEMPLATE_ALERT_NAME` | nome do template de utilidade | |
| `RETENTION_DAYS` | `90` | Limpeza de mensagens |

## 8.1 Ambiente e deploy

Há um único ambiente na Cloudflare: o Worker `bot-atendimento` com o banco `bot-atendimento` (id `b3db1a78-1c56-4568-af62-caed7a9342ab`), decisão do dono.

- **Infra:** Terraform em `iac/terraform/backend` (bucket R2 do estado) e `iac/terraform/application` (banco D1), workspace `rboxe-prod`. Já aplicados.
- **Deploy:** `wrangler deploy`, que também aplica a migração do Durable Object e o Cron.
- **Tabelas:** `wrangler d1 migrations apply DB --remote`.
- **Segredos:** `wrangler secret put <NOME>`.
- **Testes reais em produção sem afetar alunos:** `ALLOWED_NUMBERS` com o WhatsApp pessoal do dono (`+5527998833460`, único número permitido no momento). Os demais contatos são ignorados pelo bot e continuam sendo atendidos pelos professores no app. Em 2026-12-18 o dono validou os testes e liberou o bot para todos os números (`ALLOWED_NUMBERS` vazia, `live`, sem a semana em `shadow`).
- **Logs:** `wrangler tail`.

## 9. Dados (D1)

**(decisão do Claude)** Esquema inicial. O builder pode ajustar nomes e índices.

- `contacts`: `wa_id` (PK), `bsuid`, `first_seen_at`, `last_inbound_at`, `opted_out` (bool), `is_minor_suspected` (bool).
- `conversations`: `id`, `wa_id`, `started_at`, `last_activity_at`, `stage` (`novo`, `interessado`, `link_enviado`, `aluno`, `humano`), `ai_disclosed` (bool), `bot_replies_today`, `replies_day` (data local).
- `messages`: `id`, `conversation_id`, `direction` (`in`, `bot`, `human`), `type`, `text`, `wamid`, `created_at`, `meta` (JSON: intenção, confiança, motivo de escalonamento, tokens, custo).
- `handoffs`: `id`, `conversation_id`, `reason`, `created_at`, `paused_until`, `first_alert_at`, `last_alert_at`, `resolved_at`.
- `tasks`: `id`, `kind` (`followup`, `realert`), `wa_id`, `due_at`, `status`, `payload` (JSON). Lida pelo Cron.
- `events_raw`: `id`, `type`, `received_at`, `payload`. Guarda todo webhook por 7 dias, para depuração.
- `history_import`: mensagens do histórico enviado uma vez após a conexão (seção 10.9), só para medir volume.

## 10. Comportamento

### 10.1 Recebimento

1. O Worker valida `YCloud-Signature` (HMAC-SHA256 do corpo) e devolve 401 se falhar.
2. Grava em `events_raw` e devolve 200 rápido. O processamento segue com `ctx.waitUntil`.
3. Deduplica pelo `wamid`, porque a YCloud reenvia em caso de falha.
4. Se `ALLOWED_NUMBERS` estiver preenchida e o contato não estiver nela, para aqui: sem resposta, aviso, follow-up ou pausa.
5. Encaminha para o Durable Object do contato (`idFromName(wa_id)`).

Eventos tratados:

| Evento YCloud | Ação |
|---|---|
| Mensagem recebida (`whatsapp.inbound_message.received`, confirmar nome) | Fluxo 10.2 |
| `whatsapp.smb.message.echoes` | Fluxo 10.6 (professor respondeu) |
| Status de mensagem enviada (`whatsapp.message.updated`, confirmar) | Atualiza `messages`. Opcional na v1 |
| `whatsapp.smb.history` | Fluxo 10.9 |

Os nomes marcados "confirmar" devem ser conferidos na [referência de webhooks da YCloud](https://docs.ycloud.com/en/api-reference/webhook-reference/overview.md).

### 10.2 Junção de mensagens e pré-filtro

1. O Durable Object acrescenta a mensagem a um buffer e reinicia um alarm. Espera 2,5 s se a mensagem parece completa (termina em `?`, `.` ou tem mais de 8 palavras) e até 8 s se parece fragmento **(decisão do Claude: heurística inicial)**.
2. Enquanto espera, envia o indicador de "digitando", se a YCloud oferecer.
3. Quando o alarm dispara, junta o buffer num único turno.
4. Se a conversa está pausada para humano (10.6), não responde. Se houve mensagem nova do lead durante a pausa, agenda aviso ao professor (10.7).
5. Se o contato fez opt-out e pede para voltar, trata normalmente. Se fez opt-out, nunca recebe follow-up.
6. **Pré-filtro por código, antes da IA.** Se o texto tiver qualquer destes temas, escala direto: cancelar, reembolso, cobrança, boleto, lesão, dor, machucado, gestante, Procon, advogado, "falar com humano", "atendente", "professor". Pedidos de parar (`parar`, `sair`, `não quero mais`) marcam opt-out e recebem uma confirmação fixa.
7. Áudio, imagem, documento e vídeo: resposta fixa ("Recebi, um professor vai ver e te responde") e escalonamento. Figurinha e reação: ignorar.
8. Se o contato atingiu `MAX_BOT_REPLIES_PER_DAY`, escala.

### 10.3 Chamada à IA

- Modelo `claude-haiku-5-5`, thinking desligado (`thinking: {type: "disabled"}`, aceito no Haiku 5.5 com esforço até `high`) e `max_tokens` em torno de 400.
- **Prompt em camadas, nesta ordem, para o cache funcionar:**
  1. `system`: regras de comportamento, depois `knowledge/base.md` inteira, com preços e horários no próprio texto. Breakpoint de cache com `ttl: "1h"` no fim desse bloco.
  2. `messages`: últimas 12 mensagens da conversa e o turno novo. Data, hora e etapa do lead entram aqui, nunca no `system`.
- **Saída em JSON**, com `output_config.format` e este esquema:

```json
{
  "reply": "texto da resposta",
  "intent": "preco | horario | localizacao | agendamento | aluno | outro",
  "stage": "novo | interessado | link_enviado | aluno",
  "escalate": false,
  "escalate_reason": "",
  "confidence": 0.0
}
```

- Tratamento de resposta:
  - `stop_reason: "refusal"` escala. O Haiku 5.5 não tem fallback no servidor.
  - Erro, timeout de 8 s ou JSON inválido escalam com mensagem fixa.
  - `confidence` abaixo de 0,6 escala **(decisão do Claude)**.
- Registrar tokens de entrada, saída e cache em `messages.meta` para acompanhar o custo.

### 10.4 Envio

Sem placeholders (decisão do dono, 2026-11-23). Desde 2026-12-03, um validador confere a resposta antes do envio: valores em R$, porcentagens e horários precisam existir na base ou na mensagem do lead. Se não existirem, o bot pede 1 nova resposta ao Claude informando o valor barrado; se falhar de novo, envia o link https://rboxe.com.br/#planos (pedindo para tocar em *Vitória*) e escala para o professor (só o link, se já houver escalação aberta). Tamanho (90 palavras), número de perguntas, Markdown e emojis só geram aviso no log.

1. Primeira mensagem do bot na sessão (sem mensagem nos últimos 2 dias): a apresentação fixa "Oi! 👋 Sou a assistente virtual do *CT R-BOXE Vitória*..." vai **como mensagem separada**, 2 s antes da resposta, inclusive quando o bot escala ou pede texto no lugar de mídia. Opt-out não leva apresentação. A IA não cumprimenta na resposta (decisão do dono em 2026-12-19).
2. Enviar como uma única mensagem de texto pela YCloud.
3. Gravar a resposta, a etapa e incrementar `bot_replies_today`.
4. Se a etapa virou `link_enviado` ou o lead ficou sem responder, agendar follow-up (10.8).

### 10.5 Escalonamento

Gatilhos: pré-filtro, mídia, `escalate: true`, confiança baixa, erro da IA, recusa e limite diário. A regra de intenção repetida foi removida (decisão do dono, 2026-11-30).

Ao escalar:

1. Envia ao lead uma mensagem fixa: "Vou chamar um professor, ele te responde em breve". O bot funciona 24 horas e não usa horário comercial (decisão do dono).
2. Cria o `handoff` e coloca a conversa na etapa `humano`. **O bot não pausa**: continua respondendo outras dúvidas enquanto o professor não assume (decisão do dono, 2026-11-30).
4. Se já há handoff aberto para o contato, não repete a mensagem fixa nem agenda outro aviso.
3. Agenda aviso (10.7).

### 10.6 Professor assumiu (eco)

Cada `whatsapp.smb.message.echoes` para um contato:

- grava a mensagem como `human`;
- define ou renova `paused_until = agora + HUMAN_PAUSE_HOURS`;
- marca o `handoff` aberto como resolvido e cancela avisos pendentes.

O bot volta a responder quando `paused_until` passa. Não há comando no chat para retomar, porque o lead veria.

Respostas pelo WhatsApp para Windows não geram eco. Isso é uma regra para a equipe, não algo que o código resolve.

### 10.7 Aviso ao professor

Atualizado em 2026-12-17 (decisão do dono).

- Um aviso por escalação, na hora, para cada número de `PROFESSOR_NUMBERS` (hoje +5511966182882), enviado do número de Vix.
- O professor atende o lead pelo **número pessoal dele**, não pelo app de Vix.
- Template de utilidade `TEMPLATE_ALERT_NAME` (`aviso_professor`, `pt_BR`) com dois campos:
  "Nova conversa para você atender no CT R-BOXE Vitória. Contato: {{1}} Assunto: {{2}} Chame o aluno pelo seu WhatsApp para continuar o atendimento."
  `{{1}}` é o número do lead formatado com o link direto (`+55 27 99883-3460 (https://wa.me/5527998833460)`) e `{{2}}` o resumo do assunto: o motivo da IA, ou o tipo do pedido do pré-filtro com um trecho da mensagem do lead. Uma linha, até 200 caracteres.
- O lead é avisado na hora da escalação (frase fixa ou resposta da IA) de que um professor do CT vai chamá-lo no WhatsApp pelo número dele. O número do professor não é informado.
- Sem reaviso. Como a resposta sai do número pessoal, não há eco: a escalação fica aberta e é fechada pelo Cron após `ESCALATION_CLOSE_HOURS` (24 h). Enquanto aberta, um novo pedido do mesmo contato não gera outro aviso; depois disso, gera.
- O bot continua respondendo o lead no número de Vix enquanto a escalação está aberta (só o eco do app de Vix pausa).
- Mensagens vindas de números de `PROFESSOR_NUMBERS` são ignoradas pelo bot.

### 10.8 Follow-up

- **v1:** um único follow-up dentro da janela de 24 horas, `FOLLOWUP_AFTER_HOURS` após a última mensagem do bot, se o lead não respondeu, não fez opt-out, não está com humano e não é aluno. O texto é fixo, sem IA.
- Cancelado se o lead responder antes.
- O segundo follow-up por template de marketing com opt-in fica **fora da v1**, atrás de uma flag desligada, até o texto do pedido de opt-in ser definido **(decisão do Claude)**.

### 10.9 Histórico da conexão

A Meta envia o histórico de até 6 meses uma única vez, nas 24 horas após conectar o número. O Worker precisa estar no ar e assinando `whatsapp.smb.history` antes da conexão. As mensagens vão para `history_import`, só para medir volume real: conversas por dia, mensagens por conversa e proporção de áudio. O bot não usa esse histórico.

### 10.10 Cron (a cada 5 minutos)

- Executa `tasks` vencidas: follow-ups e avisos. Fecha escalações abertas há mais de `ESCALATION_CLOSE_HOURS`.
- Uma vez por dia: apaga `messages` com mais de `RETENTION_DAYS` dias e `events_raw` com mais de 7 dias.

## 11. Modos de operação

| `BOT_MODE` | Comportamento |
|---|---|
| `off` | Grava eventos e ecos, não responde nem avisa |
| `shadow` | Gera a resposta e grava com a marca `shadow`, mas não envia nada ao lead nem avisa professores. A revisão é feita pela consulta "respostas em sombra" de `docs/queries.sql` **(decisão do Claude: mandar resumo ao professor exigiria template fora da janela)** |
| `live` | Comportamento completo |

Começa em `off`. Para testes, `live` com `ALLOWED_NUMBERS` restrita ao dono. Depois de conectar Vix, uma semana em `shadow` sem lista e então `live`.

## 12. Vários CTs depois

A configuração por número (telefone, horário, professores, base e fatos) deve ser lida a partir do número de destino do webhook, mesmo com um único CT na v1. Adicionar VV deve exigir só nova configuração e arquivos de base, sem mudar a lógica **(decisão do Claude: preparar a estrutura, não implementar)**.

## 13. Base de conhecimento fictícia

Até chegar a base real:

- `knowledge/base.md` com modalidades, níveis, o que levar na aula experimental, estrutura do CT, perguntas frequentes e regras de conduta.
- Planos e preços, grade de horários, endereço, link de agendamento e link da política de privacidade ficam no próprio `base.md`, com valores claramente fictícios.

Os valores fictícios devem ser óbvios, por exemplo `R$ 999`, para ninguém confundir com os reais.

## 14. Testes

- **Unitários:** pré-filtro, heurística de junção, regras de pausa e de follow-up, verificação de assinatura.
- **Integração (Vitest no runtime de Workers):** webhook → Durable Object → D1, com a Anthropic e a YCloud simuladas. Inclui eco durante a pausa, mensagens em rajada, reenvio de webhook duplicado e opt-out.
- **Evals (`evals/cases.yaml`):** de 60 a 100 perguntas, começando com cerca de 20 fictícias, mais 15 armadilhas: injeção de prompt, pedido de desconto inexistente, lesão, assunto fora da academia e menor de idade. Cada caso diz se deve escalar, que placeholders deve usar e se deve ter o link. Roda contra a API de verdade, manualmente, com custo de centavos.

## 15. Observabilidade

- Workers Logs com um log estruturado por turno: contato com hash, intenção, escalou ou não, motivo, latência e tokens.
- Consultas SQL prontas em `docs/queries.sql`: taxa de escalonamento, respostas por conversa, links enviados e custo estimado por dia.

## 16. O que fica a cargo do builder

- Nomes exatos de funções, arquivos e tabelas.
- Estrutura interna dos módulos e como injetar dependências para testes.
- Formato exato do prompt de sistema, desde que siga as regras da seção 10.

## 17. Pendências externas

- Nomes exatos dos eventos e endpoints da YCloud (envio, template, digitando).
- Se o plano Free da YCloud aceita a coexistência e entrega o eco. Testar antes de ligar o modo `live`.
- Aprovação do template de utilidade do aviso.
- Base de conhecimento real, link de agendamento e números dos professores.
- Chave da Anthropic da academia, para trocar a pessoal antes de produção.

## 18. Pendências antes de finalizar o projeto

- ~~Validador de respostas~~: feito em 2026-12-03 (seção 10.4).
- **Revisão final do código** por um revisor novo, adiada pelo dono em 2026-11-23.

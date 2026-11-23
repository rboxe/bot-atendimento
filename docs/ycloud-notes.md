# YCloud: formatos usados pelo bot

Levantado da documentação oficial em 2026-11-23. Fontes no fim do arquivo.

## Autenticação

- Base: `https://api.ycloud.com/v2`
- Header: `X-API-Key: <YCLOUD_API_KEY>`

## Assinatura do webhook

- Header: `YCloud-Signature: t=<unix em segundos>,s=<assinatura em hex>`
- Conteúdo assinado: `<timestamp>.<corpo bruto da requisição>` (sem reserializar o JSON).
- Algoritmo: HMAC-SHA256 com o segredo do endpoint (prefixo `whsec_`, mostrado ao criar o endpoint em Developers > Webhook), em hexadecimal.
- Comparação em tempo constante. Tolerância de 5 minutos no timestamp (política nossa; a YCloud não define).
- Responder 2xx rápido (menos de 6 s). Reenvios em 10 s, 30 s, 5 min, 30 min, 1 h, 2 h e 2 h; o endpoint pode ser suspenso.

## Enviar texto

`POST /v2/whatsapp/messages/sendDirectly` (síncrono, devolve o `wamid`). A alternativa `POST /v2/whatsapp/messages` enfileira e é assíncrona.

```json
{ "from": "+5527...", "to": "+5527...", "type": "text", "text": { "body": "Olá!" } }
```

- `from`: número da empresa em E.164 com `+`. `to`: número do contato em E.164.
- Resposta: `id`, `wamid`, `wabaId`, `from`, `to`, `type`, `status` (`accepted`), `metaMessageStatus`, `externalId`.

## Enviar template

Mesmo endpoint, com `type: "template"`:

```json
{
  "from": "+5527...", "to": "+5527...", "type": "template",
  "template": {
    "name": "aviso_professor",
    "language": { "code": "pt_BR" },
    "components": [{ "type": "body", "parameters": [{ "type": "text", "text": "3" }] }]
  }
}
```

O template precisa estar aprovado.

## Digitando e lida

- `POST /v2/whatsapp/inboundMessages/{id}/typing`: mostra "digitando" e marca como lida. Some com a resposta ou após 25 s. `{id}` é o id YCloud da mensagem recebida (o `wamid` também é aceito). Sem corpo.
- `POST /v2/whatsapp/inboundMessages/{id}/markAsRead`: só marca como lida.

## Eventos do webhook

Envelope comum: `id` (único por evento, usar para deduplicar), `type`, `apiVersion`, `createTime`.

| `type` | Objeto | Uso no bot |
|---|---|---|
| `whatsapp.inbound_message.received` | `whatsappInboundMessage` | Mensagem do contato |
| `whatsapp.smb.message.echoes` | `whatsappMessage` | Professor respondeu pelo app (pausa o bot) |
| `whatsapp.message.updated` | `whatsappMessage` | Status de envio (`accepted`, `sent`, `delivered`, `read`, `failed`) |
| `whatsapp.smb.history` | `whatsappInboundMessage` ou `whatsappMessage`, mais `phase` e `progress` | Histórico enviado uma vez após a conexão |

`whatsappInboundMessage`: `id`, `wamid`, `wabaId`, `from` (contato, E.164), `fromUserId` (BSUID), `customerProfile.name`, `to` (empresa, E.164), `sendTime`, `type`, `text.body`, `context` (resposta a outra mensagem), `referral` (anúncio).

Tipos de mensagem recebida: `text`, `image`, `video`, `audio`, `document`, `sticker`, `contacts`, `location`, `interactive`, `button`, `reaction`, `request_welcome`, `order`, `system`, `unsupported`.

`whatsappMessage` (eco e status): `id`, `wamid`, `from` (empresa), `to` (contato), `type`, `text.body`, `status`, `createTime`, `sendTime`.

Entrega pelo menos uma vez e sem ordem garantida: deduplicar pelo `id` do evento. Status de uma mesma mensagem podem chegar repetidos ou fora de ordem.

## Não documentado

- Se reenvios de `whatsapp.inbound_message.received` mantêm o mesmo `id` de evento (a doc só afirma isso para Messenger). Por isso o bot também deduplica pelo `wamid`.
- O corpo da resposta de `typing` (a referência diz `{"success": true}`; o guia diz que é vazio).

## Fontes

- https://docs.ycloud.com/en/api-reference/guides/api-fundamentals/implement-a-webhook-receiver.md
- https://docs.ycloud.com/en/api-reference/guides/api-fundamentals/configure-webhooks.md
- https://docs.ycloud.com/en/api-reference/guides/whatsapp-platform/send-whatsapp-message.md
- https://docs.ycloud.com/api-reference/whatsapp-messages/send-a-message-directly.md
- https://docs.ycloud.com/en/api-reference/guides/whatsapp-platform/handle-whatsapp-inbound-messages.md
- https://docs.ycloud.com/en/api-reference/webhook-reference/whatsapp-inbound-message-received.md
- https://docs.ycloud.com/en/api-reference/webhook-reference/whatsapp-message-updated.md
- https://docs.ycloud.com/en/api-reference/webhook-reference/whatsapp-smb-message-echoes.md
- https://docs.ycloud.com/en/api-reference/webhook-reference/whatsapp-smb-history.md

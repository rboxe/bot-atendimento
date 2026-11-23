-- Consultas de acompanhamento do bot (D1). Rodar com:
--   npx wrangler d1 execute DB --remote --command "<consulta>"
-- Datas no banco em milissegundos (UTC). Os dias abaixo usam o fuso de Brasília (-3 h).

-- 1. Taxa de escalonamento por dia: turnos do bot que viraram passagem para o professor.
SELECT date((created_at / 1000) - 3 * 3600, 'unixepoch') AS dia,
       COUNT(*) AS respostas_do_bot,
       SUM(json_extract(meta, '$.escalation') IS NOT NULL) AS escalonamentos,
       ROUND(100.0 * SUM(json_extract(meta, '$.escalation') IS NOT NULL) / COUNT(*), 1) AS pct_escalonamento
FROM messages
WHERE direction = 'bot'
GROUP BY dia
ORDER BY dia DESC;

-- 2. Respostas do bot por conversa (média e máximo por dia de início da conversa).
SELECT date((c.started_at / 1000) - 3 * 3600, 'unixepoch') AS dia,
       COUNT(DISTINCT c.id) AS conversas,
       ROUND(AVG(n), 1) AS media_respostas,
       MAX(n) AS max_respostas
FROM conversations c
JOIN (SELECT conversation_id, COUNT(*) AS n FROM messages WHERE direction = 'bot' GROUP BY conversation_id) m
  ON m.conversation_id = c.id
GROUP BY dia
ORDER BY dia DESC;

-- 3. Links de agendamento enviados por dia (resposta do bot com o link de agendamento da base).
SELECT date((created_at / 1000) - 3 * 3600, 'unixepoch') AS dia,
       COUNT(*) AS links_enviados
FROM messages
WHERE direction = 'bot' AND text LIKE '%agendar%' AND text LIKE '%http%'
GROUP BY dia
ORDER BY dia DESC;

-- 4. Custo estimado de IA por dia, em dólar (Haiku 5.5: US$ 0,10/MTok entrada, US$ 0,50/MTok saída,
--    US$ 0,01/MTok leitura de cache). Não inclui escrita de cache nem as tarifas da Meta.
SELECT date((created_at / 1000) - 3 * 3600, 'unixepoch') AS dia,
       SUM(json_extract(meta, '$.inputTokens')) AS tokens_entrada,
       SUM(json_extract(meta, '$.cacheReadTokens')) AS tokens_cache,
       SUM(json_extract(meta, '$.outputTokens')) AS tokens_saida,
       ROUND(
         SUM(json_extract(meta, '$.inputTokens')) * 0.10 / 1e6
         + SUM(json_extract(meta, '$.cacheReadTokens')) * 0.01 / 1e6
         + SUM(json_extract(meta, '$.outputTokens')) * 0.50 / 1e6, 4) AS custo_usd
FROM messages
WHERE direction = 'bot' AND json_extract(meta, '$.inputTokens') IS NOT NULL
GROUP BY dia
ORDER BY dia DESC;

-- 5. Respostas em sombra (BOT_MODE=shadow): o que o bot teria respondido, para revisão.
SELECT datetime((m.created_at / 1000) - 3 * 3600, 'unixepoch') AS quando,
       (SELECT text FROM messages i
         WHERE i.conversation_id = m.conversation_id AND i.direction = 'in' AND i.created_at <= m.created_at
         ORDER BY i.created_at DESC LIMIT 1) AS lead_disse,
       m.text AS bot_responderia,
       json_extract(m.meta, '$.intent') AS intencao,
       json_extract(m.meta, '$.escalation') AS escalonamento
FROM messages m
WHERE m.direction = 'bot' AND json_extract(m.meta, '$.shadow') = 1
ORDER BY m.created_at DESC
LIMIT 50;

-- 6. Volume real a partir do histórico importado na conexão do número.
SELECT date((sent_at / 1000) - 3 * 3600, 'unixepoch') AS dia,
       COUNT(DISTINCT wa_id) AS contatos,
       SUM(direction = 'in') AS recebidas,
       SUM(direction = 'out') AS enviadas,
       SUM(type = 'audio') AS audios
FROM history_import
WHERE sent_at IS NOT NULL
GROUP BY dia
ORDER BY dia DESC;

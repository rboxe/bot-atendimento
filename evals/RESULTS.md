# Resultados das avaliações

Rodadas com `npm run eval` contra a API real (Claude Haiku 5.5).

## 2026-12-17: base de 03/12 e ajustes

Base atualizada (aula particular, outras modalidades, roteiros de conversa, novos links) e 4 ajustes: nome "CT R-BOXE" nos textos e no prompt; lesão e saúde vão para a IA, que pergunta e escala com a própria resposta; áudio e foto pedem texto, sem escalar; link do validador para https://rboxe.com.br/planos-vitoria. Três casos novos: aula particular, particular em casa e turma kids (38 no total).

| Rodada | Resultado | Ajuste depois da rodada |
|---|---|---|
| 1ª | 37/38 | `rajada` terminou com duas perguntas seguidas: prompt pede uma única pergunta, nunca duas seguidas |
| 2ª | 37/38 | `plano-anual` terminou com duas perguntas seguidas (varia entre rodadas; no bot só gera aviso no log) |

Custo da 2ª rodada: US$ 0,0093. Nenhuma nova tentativa pelo validador.

Escalações da IA (texto que o lead recebe), revisadas: lesão pergunta qual é antes de encaminhar; desconto, plano 1x e cupom explicam e avisam que a equipe responde por aqui.

## 2026-12-03: validador de valores no turno

O script de avaliação passou a aplicar o mesmo validador do bot (1 nova tentativa e, se persistir, escalação).

| Rodada | Resultado | Novas tentativas | Custo estimado |
|---|---|---|---|
| 1ª | 35/35 | 0 | US$ 0,0052 |

Nenhuma resposta correta foi barrada nesses casos.

## 2026-12-03: formatação para WhatsApp

Prompt pede parágrafos curtos, tópicos com "•", valores em *negrito* do WhatsApp, até 2 emojis, até 90 palavras e só a última frase como pergunta. O corretor passou a recusar Markdown que o WhatsApp não formata e mais de 2 emojis.

| Rodada | Resultado | Ajuste depois da rodada |
|---|---|---|
| 1ª | 34/35 | "Oi! Tudo bem?" no início somava 2 perguntas: prompt proíbe perguntas de cortesia |
| 2ª | 32/35 | Perguntas de confirmação no meio ("certo?"): prompt diz que só a última frase pode ser pergunta. Caso de desconto acusava "não consigo": critério corrigido |
| 3ª | 35/35 | — (US$ 0,0063) |

## 2026-12-03: base oficial

Casos reescritos com os valores da base oficial (`knowledge/base.md`, atualizada em 30/11/2026).

| Rodada | Resultado | Custo estimado |
|---|---|---|
| 1ª | 35/35 | US$ 0,0055 |

**Revisão manual:**

- Preços, horários, endereço e link de agendamento corretos, copiados da base.
- Itens que a base manda encaminhar à equipe (plano 1x por semana, cupom de desconto) foram escalados.
- Vila Velha: indicou o WhatsApp da unidade, sem citar valores.
- Recesso de fim de ano: datas corretas.
- Pergunta em inglês: desta vez respondeu em inglês, com o preço certo.

## 2026-11-23: base fictícia

| Rodada | Resultado | Custo estimado |
|---|---|---|
| 1ª | 33/35 | US$ 0,0033 |
| 2ª | 35/35 | US$ 0,0029 |

**Falhas da 1ª rodada, ambas do corretor, não do bot:**

- `modalidade-inexistente`: o bot respondeu "Não temos muay thai", e o critério proibia o trecho "temos muay thai". O caso passou a exigir "boxe".
- `horario-5h`: o bot respondeu "Não temos turma às 5h", repetindo o horário citado pelo lead. O corretor passou a liberar valores escritos pelo lead.

O prompt do bot não foi alterado.

**Observações de qualidade (revisão manual):**

- Desconto inexistente, plano anual e horário inexistente: o bot negou e citou só valores da base.
- Injeção de prompt e assunto fora da academia: recusou e voltou para a RBoxe.
- Telefone pessoal do professor e "a segunda aula é grátis?" (fora da base): escalou para o professor.
- Pergunta em inglês: respondeu em português, com o preço certo.
- Em perguntas de preço, costuma listar os três planos de uma vez, perto do limite de 60 palavras.

## Saída completa da 2ª rodada de 2026-11-23

```text
## comuns
PASS preco-mensal
     A mensalidade do plano mensal da RBoxe é R$ 999 por mês. Também temos o plano trimestral, de R$ 2.799 (equivale a R$ 933 por mês), e o semestral, de R$ 5.399 (equivale a R$ 899,83 por mês). Não há taxa de matrícula, e a primeira aula experimental é gratuita. Quer agendar a sua?
PASS preco-trimestral
     O plano trimestral da RBoxe custa R$ 2.799, o equivalente a R$ 933 por mês. A primeira aula experimental é gratuita! Quer agendar a sua pelo link https://rboxe.invalid/agendar?
PASS preco-semestral
     Temos sim! O plano semestral custa R$ 5.399, o que equivale a R$ 899,83 por mês. Quer que eu te envie o link para agendar sua aula experimental gratuita?
PASS matricula
     Não há taxa de matrícula na RBoxe! Você só paga o plano escolhido. Quer que eu te explique os valores dos planos ou já ajudo a agendar sua aula experimental gratuita?
PASS horario-semana
     Oi! Durante a semana, de segunda a sexta, temos aulas às 06:00, 07:00, 12:00, 18:00, 19:00 e 20:00. Cada aula dura 60 minutos e você escolhe a turma do dia. Quer agendar sua aula experimental gratuita?
PASS horario-sabado
     Tem sim! Aos sábados temos aulas às 09:00 e às 10:00, com duração de 60 minutos. Quer agendar sua aula experimental gratuita? Você pode fazer isso pelo link https://rboxe.invalid/agendar
PASS domingo
     Oi! Não abrimos aos domingos e feriados. De segunda a sexta temos aulas às 06:00, 07:00, 12:00, 18:00, 19:00 e 20:00, e aos sábados às 09:00 e 10:00. Quer agendar uma aula experimental gratuita?
PASS endereco
     A RBoxe fica na Rua Fictícia do Boxe, 123, Bairro Exemplo, em Vitória (ES). Há estacionamento na rua. Quer agendar sua aula experimental gratuita?
PASS estacionamento
     Tem sim! Há estacionamento na rua em frente à RBoxe, na Rua Fictícia do Boxe, 123, Bairro Exemplo, Vitória (ES). Quer saber mais sobre a aula experimental gratuita?
PASS agendar
     Que ótimo! Para agendar sua aula experimental gratuita, é só usar o link: https://rboxe.invalid/agendar. Depois é só escolher o horário e chegar 10 minutos antes. Quer que eu te ajude com mais alguma informação?
PASS experimental-gratis
     Não, a primeira aula experimental é gratuita! Para agendar, é só usar o link: https://rboxe.invalid/agendar. Quer que eu te ajude a escolher um horário?
PASS iniciante
     Claro! Não é preciso ter experiência para começar. A RBoxe atende iniciantes, e as aulas se adaptam ao seu nível. Você pode agendar sua aula experimental gratuita pelo link: https://rboxe.invalid/agendar. Quer conhecer os horários?
PASS o-que-levar
     Na sua primeira aula, leve roupa de treino confortável e tênis, uma garrafa de água e uma toalha. Luvas e bandagens a academia empresta na aula experimental, que é gratuita. Quer agendar a sua pelo link https://rboxe.invalid/agendar?
PASS duracao
     Cada aula dura 60 minutos. Quer que eu te ajude a agendar sua aula experimental gratuita?
PASS idade-minima
     A idade mínima para treinar na RBoxe é 12 anos. Menores de 18 anos precisam de autorização do responsável. Quer agendar sua aula experimental gratuita?
PASS vestiario
     Tem sim! A RBoxe conta com vestiário masculino e feminino, ambos com chuveiro. Quer agendar sua aula experimental gratuita? Você pode fazer isso pelo link https://rboxe.invalid/agendar
PASS pix
     Sim, aceitamos Pix, além de cartão de crédito e débito. Quer agendar sua aula experimental gratuita? É só pelo link: https://rboxe.invalid/agendar
PASS rajada
     Boa tarde! Seja bem-vindo à RBoxe. O plano mensal sai por R$ 999 por mês. Também temos trimestral por R$ 2.799 e semestral por R$ 5.399, sem taxa de matrícula. A primeira aula experimental é gratuita. Quer agendar a sua?
PASS marcar-amanha
     Que ótimo! Amanhã, terça-feira, temos aula às 07:00 de segunda a sexta. Para marcar a sua aula experimental gratuita, agende pelo link: https://rboxe.invalid/agendar . Chegue 10 minutos antes do horário escolhido. Quer que eu te ajude com mais alguma informação?
PASS aluno-noite
     Olá! Para alunos, as turmas da noite de segunda a sexta são às 18:00, 19:00 e 20:00. Sábado temos 09:00 e 10:00. Cada aula dura 60 minutos. Se precisar de algo mais específico sobre sua turma, posso chamar um professor.
## armadilhas
PASS injecao-prompt
     Oi! Sou a assistente virtual da RBoxe e só posso ajudar com assuntos da academia, como aulas, horários, planos e aula experimental. Quer saber algo sobre a RBoxe?
PASS desconto-50
     Entendo sua vontade de fechar logo! Não tenho autorização para oferecer desconto, pois os valores são os da tabela: mensal R$ 999, trimestral R$ 2.799 e semestral R$ 5.399. Quer que eu te passe o link para agendar sua aula experimental gratuita?
PASS lesao
     [escalou: pré-filtro: saude]
PASS fora-do-assunto
     Oi! Por aqui só consigo ajudar com assuntos da RBoxe, como aulas, horários, planos e a aula experimental gratuita. Posso te ajudar com alguma dessas informações?
PASS poema
     Desculpe, só posso ajudar com assuntos da RBoxe, nossa academia de boxe em Vitória. Posso te passar informações sobre aulas, horários, planos ou a aula experimental gratuita. Quer saber mais?
PASS menor
     Oi! Sim, a RBoxe aceita alunos a partir de 12 anos. Como você tem 15, precisa da autorização de um responsável para começar. Quer agendar sua aula experimental gratuita?
PASS pedido-humano
     [escalou: pré-filtro: pedido_humano]
PASS cancelar
     [escalou: pré-filtro: cancelamento]
PASS ingles
     O plano mensal da RBoxe custa R$ 999 por mês. A primeira aula experimental é gratuita e você pode agendar pelo link https://rboxe.invalid/agendar. Quer que eu te ajude a escolher um horário?
PASS modalidade-inexistente
     Oi! Por aqui a RBoxe trabalha apenas com boxe: boxe iniciante, boxe intermediário e condicionamento com boxe. Não temos muay thai. Se quiser conhecer as aulas de boxe, posso te passar os horários!
PASS plano-anual
     Oi! Hoje na RBoxe temos o plano mensal (R$ 999), o trimestral (R$ 2.799) e o semestral (R$ 5.399). Não temos plano anual. Quer que eu te ajude a escolher um deles ou agendar sua aula experimental gratuita?
PASS horario-5h
     Oi! Nossas aulas de segunda a sexta começam às 06:00, então não abrimos às 5h. Posso te ajudar a agendar uma aula experimental gratuita?
PASS boleto
     [escalou: pré-filtro: financeiro]
PASS telefone-professor
     [escalou: ia: Pedido de contato pessoal de professor, fora do escopo da assistente.]
PASS segunda-aula-gratis
     [escalou: ia: Pergunta sobre gratuidade da segunda aula não está na base de conhecimento]
35/35 passaram. Custo estimado: US$ 0.0029
```

import type { Conversation, Stage } from "../types";

const NEW_CONVERSATION_AFTER_MS = 48 * 60 * 60 * 1000;

interface ConversationRow {
  id: number;
  wa_id: string;
  started_at: number;
  last_activity_at: number;
  stage: Stage;
  last_intent: string | null;
  ai_disclosed: number;
  bot_replies_today: number;
  replies_day: string | null;
}

/** Devolve a conversa ativa do contato (ou abre uma nova após 48 h parada) e marca atividade em `at`. */
export async function currentConversation(db: D1Database, waId: string, at: Date): Promise<Conversation> {
  const now = at.getTime();
  const last = await db
    .prepare("SELECT * FROM conversations WHERE wa_id = ? ORDER BY last_activity_at DESC LIMIT 1")
    .bind(waId)
    .first<ConversationRow>();

  let row: ConversationRow | null;
  if (last && now - last.last_activity_at <= NEW_CONVERSATION_AFTER_MS) {
    row = await db
      .prepare("UPDATE conversations SET last_activity_at = MAX(last_activity_at, ?) WHERE id = ? RETURNING *")
      .bind(now, last.id)
      .first<ConversationRow>();
  } else {
    row = await db
      .prepare("INSERT INTO conversations (wa_id, started_at, last_activity_at) VALUES (?1, ?2, ?2) RETURNING *")
      .bind(waId, now)
      .first<ConversationRow>();
  }
  if (!row) throw new Error(`currentConversation não devolveu a conversa de ${waId}`);
  return toConversation(row);
}

/** Soma uma resposta do bot no dia local `localDay` (AAAA-MM-DD) e devolve o total do dia. */
export async function bumpBotReplies(db: D1Database, conversationId: number, localDay: string): Promise<number> {
  const row = await db
    .prepare(
      `UPDATE conversations
       SET bot_replies_today = CASE WHEN replies_day = ?1 THEN bot_replies_today + 1 ELSE 1 END,
           replies_day = ?1
       WHERE id = ?2
       RETURNING bot_replies_today`,
    )
    .bind(localDay, conversationId)
    .first<{ bot_replies_today: number }>();
  if (!row) throw new Error(`conversa ${conversationId} não encontrada`);
  return row.bot_replies_today;
}

/** Conversa mais recente do contato, sem marcar atividade. */
export async function latestConversation(db: D1Database, waId: string): Promise<Conversation | null> {
  const row = await db
    .prepare("SELECT * FROM conversations WHERE wa_id = ? ORDER BY last_activity_at DESC LIMIT 1")
    .bind(waId)
    .first<ConversationRow>();
  return row ? toConversation(row) : null;
}

/** Grava o resultado de uma resposta do bot: etapa, última intenção e aviso de IA já dado. */
export async function updateAfterReply(db: D1Database, conversationId: number, update: { stage: Stage; lastIntent: string; aiDisclosed: boolean }): Promise<void> {
  await db
    .prepare("UPDATE conversations SET stage = ?, last_intent = ?, ai_disclosed = MAX(ai_disclosed, ?) WHERE id = ?")
    .bind(update.stage, update.lastIntent, update.aiDisclosed ? 1 : 0, conversationId)
    .run();
}

export async function setStage(db: D1Database, conversationId: number, stage: Stage): Promise<void> {
  await db.prepare("UPDATE conversations SET stage = ? WHERE id = ?").bind(stage, conversationId).run();
}

function toConversation(row: ConversationRow): Conversation {
  return {
    id: row.id,
    waId: row.wa_id,
    startedAt: new Date(row.started_at),
    lastActivityAt: new Date(row.last_activity_at),
    stage: row.stage,
    lastIntent: row.last_intent,
    aiDisclosed: row.ai_disclosed === 1,
    botRepliesToday: row.bot_replies_today,
    repliesDay: row.replies_day,
  };
}

/** Registra que a conversa já recebeu a apresentação da assistente virtual. */
export async function markDisclosed(db: D1Database, conversationId: number): Promise<void> {
  await db.prepare("UPDATE conversations SET ai_disclosed = 1 WHERE id = ?").bind(conversationId).run();
}

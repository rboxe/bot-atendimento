export interface Contact {
  waId: string;
  firstSeenAt: Date;
  lastInboundAt: Date | null;
  optedOut: boolean;
  pausedUntil: Date | null;
}

export type Stage = "novo" | "interessado" | "link_enviado" | "aluno" | "humano";

export interface Conversation {
  id: number;
  waId: string;
  startedAt: Date;
  lastActivityAt: Date;
  stage: Stage;
  lastIntent: string | null;
  aiDisclosed: boolean;
  botRepliesToday: number;
  /** Dia local (AAAA-MM-DD) a que botRepliesToday se refere. */
  repliesDay: string | null;
}

export type Direction = "in" | "bot" | "human";

export interface NewMessage {
  conversationId: number;
  direction: Direction;
  type: string;
  text: string | null;
  wamid: string | null;
  createdAt: Date;
  meta?: Record<string, unknown>;
}

export interface StoredMessage extends NewMessage {
  id: number;
}

export type TaskKind = "followup" | "alert" | "realert";
export type TaskStatus = "pending" | "done" | "cancelled" | "skipped";

export interface NewTask {
  kind: TaskKind;
  waId: string;
  dueAt: Date;
  payload: Record<string, unknown>;
}

export interface Task extends NewTask {
  id: number;
  status: TaskStatus;
}

export type InboundType = "text" | "audio" | "image" | "video" | "document" | "sticker" | "reaction" | "other";

export interface InboundMessage {
  waId: string;
  wamid: string;
  /** Id YCloud da mensagem recebida, usado para mostrar "digitando". */
  ycloudId?: string;
  contactName?: string;
  type: InboundType;
  text?: string;
  at: Date;
}

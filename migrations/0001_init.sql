-- Datas em milissegundos desde 1970 (INTEGER).

CREATE TABLE contacts (
  wa_id TEXT PRIMARY KEY,
  bsuid TEXT,
  first_seen_at INTEGER NOT NULL,
  last_inbound_at INTEGER,
  opted_out INTEGER NOT NULL DEFAULT 0,
  is_minor_suspected INTEGER NOT NULL DEFAULT 0,
  paused_until INTEGER
);

CREATE TABLE conversations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  wa_id TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  last_activity_at INTEGER NOT NULL,
  stage TEXT NOT NULL DEFAULT 'novo',
  last_intent TEXT,
  ai_disclosed INTEGER NOT NULL DEFAULT 0,
  bot_replies_today INTEGER NOT NULL DEFAULT 0,
  replies_day TEXT
);
CREATE INDEX idx_conversations_wa_id ON conversations (wa_id, last_activity_at);

CREATE TABLE messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('in', 'bot', 'human')),
  type TEXT NOT NULL,
  text TEXT,
  wamid TEXT,
  created_at INTEGER NOT NULL,
  meta TEXT
);
CREATE UNIQUE INDEX idx_messages_wamid ON messages (wamid) WHERE wamid IS NOT NULL;
CREATE INDEX idx_messages_conversation ON messages (conversation_id, created_at);

CREATE TABLE handoffs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL,
  wa_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  paused_until INTEGER NOT NULL,
  first_alert_at INTEGER,
  last_alert_at INTEGER,
  resolved_at INTEGER
);
CREATE INDEX idx_handoffs_open ON handoffs (wa_id, resolved_at);

CREATE TABLE tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK (kind IN ('followup', 'alert', 'realert')),
  wa_id TEXT NOT NULL,
  due_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  payload TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_tasks_due ON tasks (status, due_at);

CREATE TABLE events_raw (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_key TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL,
  received_at INTEGER NOT NULL,
  payload TEXT NOT NULL
);
CREATE INDEX idx_events_received ON events_raw (received_at);

CREATE TABLE history_import (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  wa_id TEXT,
  direction TEXT,
  type TEXT,
  sent_at INTEGER,
  payload TEXT NOT NULL
);

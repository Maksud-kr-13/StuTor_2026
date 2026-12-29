-- StuTor Cloudflare D1 chat schema
CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  participant_a TEXT NOT NULL,
  participant_b TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  participant_a_unique TEXT,
  participant_b_unique TEXT
);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL,
  sender_uid TEXT NOT NULL,
  sender_unique_id TEXT NOT NULL,
  sender_name TEXT NOT NULL,
  text TEXT NOT NULL,
  sent_at TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  attachment_json TEXT,
  reply_to TEXT,
  forwarded INTEGER NOT NULL DEFAULT 0,
  delivered_at INTEGER,
  unsent INTEGER NOT NULL DEFAULT 0,
  reactions_json TEXT,
  deleted_for_json TEXT NOT NULL DEFAULT '{}',
  expires_at INTEGER NOT NULL,
  FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS presence (
  conversation_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  unique_id TEXT NOT NULL,
  name TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (conversation_id, uid),
  FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_messages_conversation_created
  ON messages (conversation_id, created_at);

CREATE INDEX IF NOT EXISTS idx_conversations_participant_a
  ON conversations (participant_a);

CREATE INDEX IF NOT EXISTS idx_conversations_participant_b
  ON conversations (participant_b);

CREATE INDEX IF NOT EXISTS idx_presence_conversation_expiry
  ON presence (conversation_id, expires_at);

CREATE TABLE IF NOT EXISTS chat_groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_by_uid TEXT NOT NULL,
  created_by_unique_id TEXT NOT NULL,
  members_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  avatar_uri TEXT
);

CREATE INDEX IF NOT EXISTS idx_chat_groups_updated_at
  ON chat_groups (updated_at DESC);

CREATE TABLE IF NOT EXISTS chat_group_messages (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  sender_uid TEXT NOT NULL,
  sender_unique_id TEXT NOT NULL,
  sender TEXT NOT NULL,
  text TEXT NOT NULL,
  sent_at TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  attachment_json TEXT,
  reply_to TEXT,
  forwarded INTEGER NOT NULL DEFAULT 0,
  delivered_at INTEGER,
  unsent INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL,
  reactions_json TEXT,
  mentions_json TEXT
);

CREATE INDEX IF NOT EXISTS idx_chat_group_messages_group_created
  ON chat_group_messages (group_id, created_at DESC);

CREATE TABLE IF NOT EXISTS chat_group_message_reads (
  group_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  read_at INTEGER NOT NULL,
  PRIMARY KEY (message_id, uid)
);

CREATE INDEX IF NOT EXISTS idx_chat_group_message_reads_group
  ON chat_group_message_reads (group_id, message_id);

CREATE TABLE IF NOT EXISTS chat_group_typing (
  group_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  unique_id TEXT NOT NULL,
  name TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (group_id, uid)
);

CREATE TABLE IF NOT EXISTS chat_socket_tickets (
  token_hash TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_chat_socket_tickets_expiry
  ON chat_socket_tickets (expires_at);

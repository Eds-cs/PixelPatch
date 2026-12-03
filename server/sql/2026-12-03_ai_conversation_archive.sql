-- 2026-12-03: archive AI assistant chats instead of deleting them.
-- archived_at set = shown under "Archived" (can be reopened, restored or
-- deleted for good there). Sending a message in it restores it.
ALTER TABLE ai_conversations
  ADD COLUMN archived_at DATETIME NULL DEFAULT NULL AFTER title;

-- 2026-12-01: people can delete their own account (Settings -> Delete account).
-- The row stays (repairs, payments, reviews and chats point at it) but its
-- personal details are wiped, and deleted_at blocks sign-in and old sessions.
-- See server/utils/accountDeletion.js.
ALTER TABLE users
  ADD COLUMN deleted_at datetime NULL DEFAULT NULL AFTER suspended_by;

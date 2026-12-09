-- 2026-12-04: in-app notifications (the bell) for clients and shop owners.
-- The notifications table existed unused (0 rows): user_id, message, is_read,
-- created_at. Added:
--   type       what happened (NEW_REQUEST, QUOTE_SENT, NEW_MESSAGE, ...)
--   title      the bold line ("New repair request")
--   link       the app route it opens ("/business/repairs/42")
--   group_key  repeated events collapse into one unread row (a chat's new
--              messages: "chat:12")
-- Written by server/utils/notifications.js.
ALTER TABLE notifications
  ADD COLUMN type VARCHAR(40) NULL AFTER user_id,
  ADD COLUMN title VARCHAR(150) NULL AFTER type,
  ADD COLUMN link VARCHAR(255) NULL AFTER message,
  ADD COLUMN group_key VARCHAR(100) NULL AFTER link,
  MODIFY COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD INDEX idx_notifications_user_time (user_id, created_at),
  ADD INDEX idx_notifications_group (user_id, group_key, is_read);

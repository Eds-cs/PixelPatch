-- 2026-12-03: PixelPatch-wide daily cap on AI assistant messages
-- (utils/ai/limits.js reserveMessage counts every account's messages today).
-- Without this index that count reads the whole ai_usage table.
ALTER TABLE ai_usage ADD INDEX ai_usage_time (created_at);

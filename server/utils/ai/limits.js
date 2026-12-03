// server/utils/ai/limits.js
// Limits on assistant messages, counted from ai_usage so they survive
// restarts and deleting chats doesn't reset them. Failed OpenAI calls don't
// count.
//   * per account: 20 messages per 10 minutes, 100 per day (resets at
//     midnight, database time = Philippine time), and ONE message at a time
//   * all of PixelPatch: AI_GLOBAL_DAILY_LIMIT messages per day (default
//     3000), a ceiling on what many accounts together can cost
// Per network address (IP): middleware/rateLimits.js `aiIpLimiter`.
import { withTransaction } from "../transaction.js";
import db from "../../config/db.js";

export const WINDOW_LIMIT = 20;
export const WINDOW_MINUTES = 10;
export const DAILY_LIMIT = 100;
export const GLOBAL_DAILY_LIMIT = Math.max(1, Number(process.env.AI_GLOBAL_DAILY_LIMIT) || 3000);
// A message still PENDING after this long is treated as abandoned (a crash
// mid-request), so it can't block the account for good. One turn takes at
// most about 90 seconds (two OpenAI calls of up to 45 s, utils/ai/assistant.js).
const IN_FLIGHT_MINUTES = 3;

/**
 * Checks every limit and, if the message may go ahead, records it as
 * PENDING in the same transaction. The account's users row is locked
 * meanwhile, so two requests sent at the same instant are checked one after
 * the other: the second sees the first and is refused. (Before 2026-12-03 the
 * check and the count were separate, so a burst of parallel requests could
 * all pass.)
 *
 * { ok: true, usageId, remainingToday } or
 * { ok: false, code, retryAfterSeconds }, code one of
 *   AI_DAILY_LIMIT  this account's 100 for today are used
 *   AI_PAUSED       PixelPatch's daily total is used (everyone, until midnight)
 *   AI_BUSY         this account's previous message is still being answered
 *   AI_RATE_LIMIT   20 in the last 10 minutes
 */
export async function reserveMessage(userId, conversationId, model) {
  return withTransaction(async (conn) => {
    await conn.query("SELECT id FROM users WHERE id = ? FOR UPDATE", [userId]);

    const [[row]] = await conn.query(
      `SELECT
          COALESCE(SUM(created_at >= CURDATE()), 0) AS today,
          COALESCE(SUM(created_at >= NOW() - INTERVAL ${WINDOW_MINUTES} MINUTE), 0) AS recent,
          COALESCE(SUM(status = 'PENDING' AND created_at >= NOW() - INTERVAL ${IN_FLIGHT_MINUTES} MINUTE), 0) AS in_flight,
          TIMESTAMPDIFF(SECOND, NOW(),
            MIN(IF(created_at >= NOW() - INTERVAL ${WINDOW_MINUTES} MINUTE, created_at, NULL)) + INTERVAL ${WINDOW_MINUTES} MINUTE) AS window_frees_in,
          TIMESTAMPDIFF(SECOND, NOW(), CURDATE() + INTERVAL 1 DAY) AS day_ends_in
         FROM ai_usage
        WHERE user_id = ? AND status <> 'FAILED'
          AND created_at >= LEAST(CURDATE(), NOW() - INTERVAL ${WINDOW_MINUTES} MINUTE)`,
      [userId]
    );
    const today = Number(row.today);
    const dayEndsIn = Math.max(60, Number(row.day_ends_in) || 0);

    if (today >= DAILY_LIMIT) return { ok: false, code: "AI_DAILY_LIMIT", retryAfterSeconds: dayEndsIn };

    // Everyone together. Not locked across accounts, so a busy moment can go a
    // few messages over: it's a cost ceiling, not an exact count.
    const [[all]] = await conn.query(
      "SELECT COUNT(*) AS n FROM ai_usage WHERE created_at >= CURDATE() AND status <> 'FAILED'"
    );
    if (Number(all.n) >= GLOBAL_DAILY_LIMIT) return { ok: false, code: "AI_PAUSED", retryAfterSeconds: dayEndsIn };

    if (Number(row.in_flight) > 0) return { ok: false, code: "AI_BUSY", retryAfterSeconds: 10 };

    if (Number(row.recent) >= WINDOW_LIMIT) {
      return { ok: false, code: "AI_RATE_LIMIT", retryAfterSeconds: Math.max(30, Number(row.window_frees_in) || 60) };
    }

    const [result] = await conn.query(
      "INSERT INTO ai_usage (user_id, conversation_id, model, status, created_at) VALUES (?, ?, ?, 'PENDING', NOW())",
      [userId, conversationId || null, model]
    );
    return { ok: true, usageId: result.insertId, remainingToday: DAILY_LIMIT - today };
  });
}

/** Saves the outcome and token counts, and logs them (no message text). */
export async function finishUsage(usageId, { ok, usage, conversationId, userId, model }) {
  const prompt = usage?.prompt_tokens ?? null;
  const completion = usage?.completion_tokens ?? null;
  console.log(`AI usage: user=${userId} model=${model} status=${ok ? "OK" : "FAILED"} prompt_tokens=${prompt ?? "-"} completion_tokens=${completion ?? "-"}`);
  try {
    await db.promise().query(
      "UPDATE ai_usage SET status = ?, prompt_tokens = ?, completion_tokens = ?, conversation_id = COALESCE(?, conversation_id) WHERE id = ?",
      [ok ? "OK" : "FAILED", prompt, completion, conversationId || null, usageId]
    );
  } catch (err) {
    console.error("AI usage update failed:", err.code || err.message);
  }
}

// server/routes/notifications.js — the bell (utils/notifications.js).
// Mounted at /api/notifications. Each account sees only its own.
import express from "express";
import db from "../config/db.js";
import { authRequired } from "../middleware/authMiddleware.js";
import { emitUnread } from "../utils/notifications.js";

const router = express.Router();
const query = (sql, params = []) => db.promise().query(sql, params).then(([rows]) => rows);

const PAGE = 30;

async function unread(userId) {
  const [row] = await query("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND is_read = 0", [userId]);
  return Number(row?.n) || 0;
}

/* GET /api/notifications?before=<id> → { notifications, unread, has_more } (newest first) */
router.get("/", authRequired, async (req, res) => {
  const before = Number(req.query.before);
  try {
    const rows = await query(
      `SELECT id, type, title, message AS body, link, is_read, created_at
         FROM notifications
        WHERE user_id = ? AND title IS NOT NULL ${Number.isSafeInteger(before) && before > 0 ? "AND id < ?" : ""}
        ORDER BY created_at DESC, id DESC
        LIMIT ?`,
      Number.isSafeInteger(before) && before > 0 ? [req.user.id, before, PAGE + 1] : [req.user.id, PAGE + 1]
    );
    res.json({
      notifications: rows.slice(0, PAGE).map((row) => ({ ...row, is_read: Number(row.is_read) === 1 })),
      unread: await unread(req.user.id),
      has_more: rows.length > PAGE,
    });
  } catch (err) {
    console.error("notifications list:", err.code || err.message);
    res.status(500).json({ message: "Couldn't load notifications." });
  }
});

/* GET /api/notifications/unread → { unread } */
router.get("/unread", authRequired, async (req, res) => {
  try {
    res.json({ unread: await unread(req.user.id) });
  } catch (err) {
    console.error("notifications unread:", err.code || err.message);
    res.status(500).json({ message: "Couldn't load notifications." });
  }
});

/* POST /api/notifications/read-all */
router.post("/read-all", authRequired, async (req, res) => {
  try {
    await query("UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0", [req.user.id]);
    emitUnread(req.user.id);
    res.json({ unread: 0 });
  } catch (err) {
    console.error("notifications read-all:", err.code || err.message);
    res.status(500).json({ message: "Couldn't mark notifications as read." });
  }
});

/* POST /api/notifications/:id/read */
router.post("/:id/read", authRequired, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) return res.status(404).json({ message: "Notification not found" });
  try {
    await query("UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?", [id, req.user.id]);
    emitUnread(req.user.id);
    res.json({ unread: await unread(req.user.id) });
  } catch (err) {
    console.error("notifications read:", err.code || err.message);
    res.status(500).json({ message: "Couldn't update the notification." });
  }
});

/*
  Removing (since 2026-12-09). Read notifications stay as history until the
  user removes them: the ✕ on one, or "Clear all". Removed rows are deleted;
  each account only ever touches its own.
*/

/* DELETE /api/notifications/:id → { unread } */
router.delete("/:id", authRequired, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) return res.status(404).json({ message: "Notification not found" });
  try {
    await query("DELETE FROM notifications WHERE id = ? AND user_id = ?", [id, req.user.id]);
    emitUnread(req.user.id);
    res.json({ unread: await unread(req.user.id) });
  } catch (err) {
    console.error("notifications remove:", err.code || err.message);
    res.status(500).json({ message: "Couldn't remove the notification. Try again." });
  }
});

/* DELETE /api/notifications → { unread: 0 } (Clear all) */
router.delete("/", authRequired, async (req, res) => {
  try {
    await query("DELETE FROM notifications WHERE user_id = ?", [req.user.id]);
    emitUnread(req.user.id);
    res.json({ unread: 0 });
  } catch (err) {
    console.error("notifications clear:", err.code || err.message);
    res.status(500).json({ message: "Couldn't clear your notifications. Try again." });
  }
});

export default router;

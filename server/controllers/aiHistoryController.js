import db from "../config/db.js";
import { withTransaction } from "../utils/transaction.js";
import { LEGACY_MARKER, parseRecommendation, savedRecommendationCards } from "./aiController.js";
import { AUTO_TITLE_SQL, DEFAULT_TITLE, isAutoTitle, titleFromMessage } from "../utils/ai/chatTitle.js";

/* ============================================
   PROMISE WRAPPER (CRITICAL)
============================================ */
const query = (sql, params = []) =>
  new Promise((resolve, reject) => {
    db.query(sql, params, (err, results) => {
      if (err) reject(err);
      else resolve(results);
    });
  });

/* ============================================
   Chats still called "New chat", or by the old global number ("Chat #41",
   used before 2026-12-03), are named from the user's first message that
   says what's wrong (utils/ai/chatTitle.js). Saved, so it happens once; a
   title the user chose is never touched. Changes `rows` in place.
============================================ */
async function nameUntitledChats(rows, userId) {
  const untitled = rows.filter((row) => isAutoTitle(row.title));
  if (!untitled.length) return;

  const messages = await query(
    `SELECT m.conversation_id, m.message_text
       FROM ai_messages m
       JOIN ai_conversations c ON c.id = m.conversation_id
      WHERE c.user_id = ? AND m.sender = 'user' AND m.conversation_id IN (?)
      ORDER BY m.id ASC`,
    [userId, untitled.map((row) => row.id)]
  );

  for (const row of untitled) {
    let title = null;
    for (const message of messages) {
      if (message.conversation_id !== row.id) continue;
      title = titleFromMessage(message.message_text);
      if (title) break;
    }
    const next = title ?? DEFAULT_TITLE;
    if (next === row.title) continue;
    row.title = next;
    try {
      await query(
        `UPDATE ai_conversations SET title = ? WHERE id = ? AND user_id = ? AND ${AUTO_TITLE_SQL}`,
        [next, row.id, userId]
      );
    } catch (err) {
      // The list still shows the new name; saving it is retried next time.
      console.error("AI chat title save failed:", err.code || err.message);
    }
  }
}

/* ============================================
   SIDEBAR: LIST CONVERSATIONS
   GET /api/ai/conversations
============================================ */
export const listConversations = async (req, res) => {
  try {
    if (!req.user || !req.user.id) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    const userId = req.user.id;
    // ?archived=1: the Archived list (since 2026-12-03). The SQL pieces
    // chosen by it are fixed strings.
    const archived = String(req.query?.archived ?? "") === "1";

    const rows = await query(
      `
      SELECT
        c.id,
        c.title,
        c.updated_at,
        c.archived_at
      FROM ai_conversations c
      WHERE c.user_id = ? AND c.archived_at IS ${archived ? "NOT NULL" : "NULL"}
      ORDER BY ${archived ? "c.archived_at" : "c.updated_at"} DESC
      LIMIT 50
      `,
      [userId]
    );

    await nameUntitledChats(rows, userId);
    res.json(rows);
  } catch (err) {
    console.error("❌ listConversations error:", err);
    res.status(500).json({ error: "Failed to load conversations" });
  }
};



/* ============================================
   LOAD MESSAGES FOR A CONVERSATION
   GET /api/ai/conversations/:id/messages
============================================ */
export const getConversationMessages = async (req, res) => {
  try {
    if (!req.user || !req.user.id) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    const userId = req.user.id;
    const conversationId = req.params.id;

    // Ownership check
    const ownership = await query(
      `
      SELECT id
      FROM ai_conversations
      WHERE id = ? AND user_id = ?
      `,
      [conversationId, userId]
    );

    if (!ownership.length) {
      return res.status(403).json({ error: "Access denied" });
    }

    const rows = await query(
      `
      SELECT
        id,
        sender,
        message_text AS text,
        timestamp,
        feedback,
        recommendation
      FROM ai_messages
      WHERE conversation_id = ? AND message_text <> ?
      ORDER BY timestamp ASC, id ASC
      `,
      [conversationId, LEGACY_MARKER]
    );

    // Shop cards are rebuilt from the live database, so a shop that is no
    // longer verified (or a service no longer approved) drops out.
    const messages = await Promise.all(rows.map(async ({ recommendation, ...message }) => {
      const cards = await savedRecommendationCards(parseRecommendation(recommendation), userId);
      return cards ? { ...message, shops: cards.shops, handoff: cards.handoff } : message;
    }));

    res.json(messages);
  } catch (err) {
    console.error("❌ getConversationMessages error:", err);
    res.status(500).json({ error: "Failed to load messages" });
  }
};

/* ==========================
   ARCHIVE / RESTORE CONVERSATION (since 2026-12-03)
   POST /api/ai/conversations/:id/archive
   POST /api/ai/conversations/:id/restore
   An archived chat leaves the main list but keeps every message; it can be
   reopened, restored, or deleted for good from the Archived list.
   updated_at is left alone (it means "last message").
========================== */
const setArchived = (archive) => async (req, res) => {
  try {
    const result = await query(
      `UPDATE ai_conversations SET archived_at = ${archive ? "COALESCE(archived_at, NOW())" : "NULL"}
        WHERE id = ? AND user_id = ?`,
      [req.params.id, req.user.id]
    );
    if (result.affectedRows === 0) return res.status(404).json({ error: "Conversation not found" });
    res.json({ success: true, archived: archive });
  } catch (err) {
    console.error(`${archive ? "Archive" : "Restore"} conversation error:`, err.code || err.message);
    res.status(500).json({ error: archive ? "Couldn't archive this chat." : "Couldn't restore this chat." });
  }
};
export const archiveConversation = setArchived(true);
export const restoreConversation = setArchived(false);

/* ==========================
   DELETE CONVERSATION
   Only an archived chat can be deleted (from the Archived list), so a chat
   is never lost by one tap in the main list.
========================== */
export const deleteConversation = async (req, res) => {
  try {
    const userId = req.user.id;
    const { id } = req.params;

    const found = await withTransaction(async (conn) => {
      // Make sure user owns this conversation
      const [[conv]] = await conn.query(
        "SELECT id, archived_at FROM ai_conversations WHERE id = ? AND user_id = ? FOR UPDATE",
        [id, userId]
      );

      if (!conv) return false;
      if (!conv.archived_at) return "NOT_ARCHIVED";

      // Delete messages first (FK safety)
      await conn.query("DELETE FROM ai_messages WHERE conversation_id = ?", [id]);

      // Delete conversation
      await conn.query("DELETE FROM ai_conversations WHERE id = ?", [id]);

      return true;
    });

    if (!found) {
      return res.status(404).json({ error: "Conversation not found" });
    }
    if (found === "NOT_ARCHIVED") {
      return res.status(409).json({ error: "Archive this chat first. Archived chats can be deleted from the Archived list.", code: "NOT_ARCHIVED" });
    }

    res.json({ success: true });
  } catch (err) {
    console.error("Delete conversation error:", err);
    res.status(500).json({ error: "Failed to delete conversation" });
  }
};

/* ==========================
   RENAME CONVERSATION
========================== */
export const renameConversation = async (req, res) => {
  try {
    const userId = req.user.id;
    const { id } = req.params;
    const { newTitle } = req.body;

    if (!newTitle || newTitle.trim().length === 0) {
      return res.status(400).json({ error: "Title required" });
    }

    const cleanTitle = newTitle.trim().slice(0, 50);

    // updated_at is left alone: it means "last message", which the history
    // list sorts and dates by. A rename is not conversation activity.
    const result = await query(
      `UPDATE ai_conversations
       SET title = ?
       WHERE id = ? AND user_id = ?`,
      [cleanTitle, id, userId]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ error: "Conversation not found" });
    }

    res.json({ success: true, title: cleanTitle });

  } catch (err) {
    console.error("Rename conversation error:", err);
    res.status(500).json({ error: "Failed to rename conversation" });
  }
};

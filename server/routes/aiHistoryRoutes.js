import express from "express";
import { authRequired } from "../middleware/authMiddleware.js";
import { LIMITS, limitText } from "../utils/inputLimits.js";
import {
  listConversations,
  getConversationMessages,
  deleteConversation,
  renameConversation,
  archiveConversation,
  restoreConversation
} from "../controllers/aiHistoryController.js";

const router = express.Router();

// Sidebar list
router.get("/conversations", authRequired, listConversations);

// Load messages when clicking a conversation
router.get(
  "/conversations/:id/messages",
  authRequired,
  getConversationMessages
);

// Archive / restore (the main list's action since 2026-12-03)
router.post("/conversations/:id/archive", authRequired, archiveConversation);
router.post("/conversations/:id/restore", authRequired, restoreConversation);

// Delete conversation (archived chats only)
router.delete("/conversations/:id", authRequired, deleteConversation);

// Rename conversation
router.put("/conversations/:id/rename", authRequired, limitText({ newTitle: ["The name", LIMITS.aiTitle] }), renameConversation);

export default router;

import express from "express";
import { analyzeIssue, recommendShops, setFeedback } from "../controllers/aiController.js";
import { authRequired } from "../middleware/authMiddleware.js";
import { aiIpBurstLimiter, aiIpDailyLimiter } from "../middleware/rateLimits.js";

const router = express.Router();

// Each message is checked against per-account limits in the controller
// (utils/ai/limits.js: one at a time, 20 per 10 minutes, 100 per day, plus a
// daily total for all of PixelPatch), and per network address here.
router.post("/analyze", authRequired, aiIpBurstLimiter, aiIpDailyLimiter, analyzeIssue);
router.post("/shops", authRequired, recommendShops);
router.put("/messages/:id/feedback", authRequired, setFeedback);
export default router;

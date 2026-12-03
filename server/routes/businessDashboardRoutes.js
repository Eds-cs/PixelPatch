import express from "express";
import { authRequired } from "../middleware/authMiddleware.js";
import { businessShopRequired } from "../middleware/businessShopMiddleware.js";
import { getBusinessDashboard } from "../controllers/businessDashboardController.js";

const router = express.Router();

router.get(
  "/dashboard",
  // Business accounts with a shop only (403 otherwise). Before 2026-12-03 this
  // relied on another router's middleware running first.
  authRequired,
  businessShopRequired,
  getBusinessDashboard
);

export default router;

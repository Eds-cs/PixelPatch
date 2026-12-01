// controllers/accountController.js
// Deleting your own account (utils/accountDeletion.js explains what is
// removed and what is kept). Only the signed-in owner can do it, and only
// after proving it's them again: the password, or Google for accounts that
// have no password.
import db from "../config/db.js";
import { comparePassword } from "../utils/hash.js";
import { verifyGoogleCredential } from "../utils/googleToken.js";
import { deleteAccount, deletionBlockers } from "../utils/accountDeletion.js";

const hasPassword = (hash) => /^\$2[aby]\$/.test(String(hash ?? ""));

/* GET /auth/account/deletion -> { can_delete, blockers, confirm_with: "PASSWORD" | "GOOGLE" } */
export const getDeletionStatus = async (req, res) => {
  try {
    const [[user]] = await db.promise().query("SELECT password_hash FROM users WHERE id = ?", [req.user.id]);
    if (!user) return res.status(404).json({ error: "Account not found." });
    const blockers = await deletionBlockers(req.user.id);
    res.json({
      can_delete: blockers.length === 0,
      blockers,
      confirm_with: hasPassword(user.password_hash) ? "PASSWORD" : "GOOGLE",
    });
  } catch (err) {
    console.error("getDeletionStatus:", { code: err.code });
    res.status(500).json({ error: "Couldn't check your account. Please try again." });
  }
};

/* POST /auth/account/delete { password } | { google_credential } */
export const deleteMyAccount = async (req, res) => {
  try {
    const [[user]] = await db.promise().query(
      "SELECT id, email, password_hash, deleted_at FROM users WHERE id = ?",
      [req.user.id]
    );
    if (!user || user.deleted_at) return res.status(404).json({ error: "Account not found." });

    if (hasPassword(user.password_hash)) {
      const password = req.body?.password;
      if (typeof password !== "string" || !password || !(await comparePassword(password, user.password_hash))) {
        return res.status(400).json({ error: "That password is incorrect.", field: "password" });
      }
    } else {
      const checked = await verifyGoogleCredential(req.body?.google_credential);
      if (checked.error || checked.email !== String(user.email).toLowerCase()) {
        return res.status(400).json({
          error: "Sign in with the Google account this PixelPatch account uses to confirm.",
          field: "google",
        });
      }
    }

    const blockers = await deletionBlockers(user.id);
    if (blockers.length) {
      return res.status(409).json({ error: blockers[0].message, code: "CANT_DELETE", blockers });
    }

    await deleteAccount(user.id);
    res.json({ success: true });
  } catch (err) {
    console.error("deleteMyAccount:", { code: err.code });
    res.status(500).json({ error: "Couldn't delete your account. Please try again." });
  }
};

// controllers/passwordResetController.js
//
// Forgot-password flow:
//   POST /api/auth/forgot-password        { email }            -> emails a 6-digit code
//   POST /api/auth/forgot-password/verify { email, code }      -> { reset_token } (code checked)
//   POST /api/auth/reset-password         { email, reset_token, password } -> sets the new password
//   (reset-password also takes { email, code, password } from older app versions)
//
// Codes live in memory, so they are lost when the server restarts and are not
// shared between server processes. There is no table for them; storing them in
// the database would need a schema change.
//
// Both endpoints answer the same way whether or not an account exists, so they
// cannot be used to find out which emails are registered.
import crypto from "crypto";
import db from "../config/db.js";
import { mailFrom, transporter } from "../config/mail.js";
import { codeEmail } from "../utils/codeEmail.js";
import { hashPassword } from "../utils/hash.js";

const CODE_TTL_MS = 10 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;
const MAX_ATTEMPTS = 5;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// email -> { userId, codeHash, expiresAt, sentAt, attempts }
// userId is null when no account exists; that entry holds a code nobody was
// sent, so it can never be used, but it behaves the same as a real one.
const resetCodes = new Map();

const normalizeEmail = (value) => String(value ?? "").trim().toLowerCase();
const hashCode = (code) => crypto.createHash("sha256").update(code).digest();
const newCode = () => crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");

const pruneExpired = () => {
  const now = Date.now();
  for (const [email, record] of resetCodes) {
    if (now > record.expiresAt) resetCodes.delete(email);
  }
};

export const requestPasswordReset = async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  if (!EMAIL_RE.test(email)) {
    return res.status(400).json({ error: "Please enter a valid email address." });
  }

  pruneExpired();
  const existing = resetCodes.get(email);
  if (existing && Date.now() - existing.sentAt < RESEND_COOLDOWN_MS) {
    return res
      .status(429)
      .json({ error: "Please wait a minute before requesting another code." });
  }

  try {
    const [rows] = await db
      .promise()
      .query("SELECT id, email, first_name FROM users WHERE email = ? AND deleted_at IS NULL LIMIT 1", [email]);
    const user = rows[0];

    const code = newCode();
    resetCodes.set(email, {
      userId: user ? user.id : null,
      codeHash: hashCode(code),
      expiresAt: Date.now() + CODE_TTL_MS,
      sentAt: Date.now(),
      attempts: 0,
    });

    if (user) {
      try {
        await transporter.sendMail({
          from: mailFrom(),
          to: user.email,
          ...codeEmail({ purpose: "PASSWORD_RESET", code, name: user.first_name }),
        });
      } catch (mailErr) {
        resetCodes.delete(email);
        console.error("PASSWORD RESET MAIL ERROR:", mailErr.code || mailErr.message);
        return res
          .status(500)
          .json({ error: "We couldn't send the reset email. Please try again later." });
      }
    }

    return res.json({
      message: "If an account exists for that email, we've sent it a 6-digit code.",
    });
  } catch (err) {
    console.error("PASSWORD RESET REQUEST ERROR:", err.code || err.message);
    return res.status(500).json({ error: "Something went wrong. Please try again." });
  }
};

const EXPIRED = "That code has expired. Request a new one.";

// Checks the code for this email. Returns the record, or { status, error }.
// Wrong guesses count towards MAX_ATTEMPTS.
function checkCode(email, code) {
  const record = resetCodes.get(email);
  if (!record || Date.now() > record.expiresAt) {
    resetCodes.delete(email);
    return { error: EXPIRED };
  }
  if (record.attempts >= MAX_ATTEMPTS) {
    resetCodes.delete(email);
    return { error: "Too many incorrect attempts. Request a new code." };
  }
  const clean = String(code ?? "").trim();
  const matches = /^\d{6}$/.test(clean) && crypto.timingSafeEqual(hashCode(clean), record.codeHash);
  if (!matches || !record.userId) {
    record.attempts += 1;
    const left = MAX_ATTEMPTS - record.attempts;
    return {
      error: left > 0 ? `That code is incorrect. ${left} ${left === 1 ? "try" : "tries"} left.` : "Too many incorrect attempts. Request a new code.",
    };
  }
  return { record };
}

/*
  POST /auth/forgot-password/verify { email, code } -> { reset_token }
  Checks the code on its own screen. A correct code is exchanged for a
  single-use reset token (only its hash is kept), valid for 10 minutes, which
  the "choose a new password" step sends instead of the code.
*/
export const verifyResetCode = (req, res) => {
  const email = normalizeEmail(req.body?.email);
  const checked = checkCode(email, req.body?.code);
  if (checked.error) return res.status(400).json({ error: checked.error, field: "code" });
  const token = crypto.randomBytes(32).toString("hex");
  checked.record.tokenHash = hashCode(token);
  checked.record.expiresAt = Date.now() + CODE_TTL_MS;
  return res.json({ reset_token: token });
};

/*
  POST /auth/reset-password { email, reset_token, password }
  (or { email, code, password }, which older app versions send).
*/
export const resetPassword = async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  const { password, reset_token: resetToken } = req.body ?? {};

  if (typeof password !== "string" || password.length < 8) {
    return res.status(400).json({ error: "Password must be at least 8 characters.", field: "password" });
  }

  let record;
  if (resetToken !== undefined) {
    record = resetCodes.get(email);
    const valid =
      record &&
      Date.now() <= record.expiresAt &&
      record.tokenHash &&
      typeof resetToken === "string" &&
      /^[0-9a-f]{64}$/.test(resetToken) &&
      crypto.timingSafeEqual(hashCode(resetToken), record.tokenHash);
    if (!valid) {
      return res.status(400).json({ error: "This reset has expired. Start again to get a new code.", code: "RESET_EXPIRED" });
    }
  } else {
    const checked = checkCode(email, req.body?.code);
    if (checked.error) return res.status(400).json({ error: checked.error, field: "code" });
    record = checked.record;
  }

  // Remove it first so the same code or token cannot be used twice.
  resetCodes.delete(email);

  try {
    const passwordHash = await hashPassword(password);
    const [result] = await db
      .promise()
      .query("UPDATE users SET password_hash = ? WHERE id = ? AND deleted_at IS NULL", [passwordHash, record.userId]);

    if (result.affectedRows === 0) {
      return res
        .status(400)
        .json({ error: "That code has expired or was never sent. Request a new one." });
    }

    return res.json({ message: "Your password has been reset." });
  } catch (err) {
    console.error("PASSWORD RESET ERROR:", err.code || err.message);
    return res.status(500).json({ error: "Something went wrong. Please try again." });
  }
};

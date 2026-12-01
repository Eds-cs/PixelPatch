// controllers/signupVerificationController.js
//
// Signup is two steps, so no account exists until its contact details are
// proven:
//   1. POST /api/auth/signup/start { email, phone } emails a 6-digit code (and
//      texts one to the phone when SMS is configured).
//   2. POST /api/auth/register with the form and the code(s) creates the
//      account (authController.register calls verifySignupCodes).
import db from "../config/db.js";
import { mailFrom, transporter } from "../config/mail.js";
import { codeEmail } from "../utils/codeEmail.js";
import { createCodeStore, CODE_MESSAGES } from "../utils/verificationCodes.js";
import { normalizePhone, PHONE_MESSAGE } from "../utils/phone.js";
import { sendSms, smsEnabled } from "../utils/sms.js";
import { accountEmailProblem } from "../utils/emailChecks.js";
const emailCodes = createCodeStore();
const phoneCodes = createCodeStore();

export const normalizeEmail = (value) => String(value ?? "").trim().toLowerCase();

export const startSignup = async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  const phone = normalizePhone(req.body?.phone);
  if (!phone) return res.status(400).json({ error: PHONE_MESSAGE, field: "phone" });
  // A real-looking address, not a throwaway inbox, on a domain that takes mail.
  const emailProblem = await accountEmailProblem(email);
  if (emailProblem) return res.status(400).json({ error: emailProblem, field: "email" });

  try {
    const [[existing]] = await db
      .promise()
      .query("SELECT id FROM users WHERE email = ? LIMIT 1", [email]);
    if (existing) {
      return res.status(409).json({ error: "An account with this email already exists.", field: "email" });
    }

    // The email code remembers the phone it was requested with, so the same
    // details have to be submitted when the account is created.
    const emailCode = emailCodes.issue(email, { phone });
    if (emailCode.tooSoon) {
      return res
        .status(429)
        .json({ error: "Please wait a minute before requesting another code." });
    }

    try {
      await transporter.sendMail({
        from: mailFrom(),
        to: email,
        ...codeEmail({ purpose: "SIGNUP", code: emailCode.code }),
      });
    } catch (mailErr) {
      emailCodes.cancel(email);
      console.error("SIGNUP MAIL ERROR:", mailErr.code || mailErr.message);
      return res
        .status(500)
        .json({ error: "We couldn't send the verification email. Please try again later." });
    }

    const verifyPhone = smsEnabled();
    if (verifyPhone) {
      const phoneCode = phoneCodes.issue(phone, { email });
      if (!phoneCode.tooSoon) {
        try {
          await sendSms(phone, `Your PixelPatch verification code is ${phoneCode.code}. It expires in 10 minutes.`);
        } catch (smsErr) {
          phoneCodes.cancel(phone);
          console.error("SIGNUP SMS ERROR:", smsErr.message);
          return res
            .status(500)
            .json({ error: "We couldn't text your phone. Check the number and try again." });
        }
      }
    }

    return res.json({
      message: verifyPhone
        ? "We sent a 6-digit code to your email and another to your phone."
        : "We sent a 6-digit code to your email.",
      phone_verification: verifyPhone,
    });
  } catch (err) {
    console.error("SIGNUP START ERROR:", err.code || err.message);
    return res.status(500).json({ error: "Something went wrong. Please try again." });
  }
};

/**
 * POST /auth/signup/verify { email, phone, email_code, phone_code? }
 * Lets the app check the code on its own screen, before asking for a password.
 * The code is NOT used up: register checks it again. Wrong guesses count
 * towards the code's limit (5) either way.
 */
export const checkSignupCode = (req, res) => {
  const problem = verifySignupCodes({
    email: normalizeEmail(req.body?.email),
    phone: normalizePhone(req.body?.phone),
    emailCode: req.body?.email_code,
    phoneCode: req.body?.phone_code,
  });
  if (problem) return res.status(400).json({ error: problem.error, field: problem.field });
  return res.json({ ok: true });
};

/**
 * Checks the signup code(s) for these details without using them up.
 * Returns null when they are valid, otherwise { field, error }.
 */
export function verifySignupCodes({ email, phone, emailCode, phoneCode }) {
  const emailResult = emailCodes.check(email, emailCode, { phone });
  if (emailResult !== "ok") {
    return {
      field: "email_code",
      error:
        emailResult === "incorrect"
          ? "That email code is incorrect, or your details changed since it was sent."
          : CODE_MESSAGES[emailResult],
    };
  }
  if (smsEnabled()) {
    const phoneResult = phoneCodes.check(phone, phoneCode, { email });
    if (phoneResult !== "ok") {
      return { field: "phone_code", error: CODE_MESSAGES[phoneResult].replace("That code", "That phone code") };
    }
  }
  return null;
}

/** Uses up the signup code(s) once the account exists. */
export function consumeSignupCodes({ email, phone }) {
  emailCodes.consume(email);
  phoneCodes.consume(phone);
}

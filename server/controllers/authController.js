import { randomUUID } from "crypto";
import db from "../config/db.js";
import jwt from "jsonwebtoken";
import { hashPassword, comparePassword } from "../utils/hash.js";
import { OAuth2Client } from "google-auth-library";
import { withTransaction } from "../utils/transaction.js";
import { SERVICE_AREA, SERVICE_AREA_MESSAGE, canonicalBarangay } from "../utils/serviceArea.js";
import { checkBirthdate } from "../utils/birthdate.js";
import { USER_COLUMNS, missingProfile, publicUser } from "../utils/accountProfile.js";
import { normalizePhone, PHONE_MESSAGE } from "../utils/phone.js";
import { SUSPENDED_CODE, SUSPENDED_MESSAGE } from "../utils/accountStatus.js";
import {
  normalizeEmail,
  verifySignupCodes,
  consumeSignupCodes,
} from "./signupVerificationController.js";

const client = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

/*
  Google issues a separate OAuth client ID per platform (web, iOS, Android),
  and an ID token's `aud` claim is whichever ID requested it. Verifying against
  a single ID therefore rejects every sign-in from the mobile apps.
  GOOGLE_CLIENT_IDS accepts a comma-separated allow-list; verification stays
  strict, it just recognises this project's other clients.
  Falls back to GOOGLE_CLIENT_ID when unset, so existing setups are unchanged.
*/
const GOOGLE_AUDIENCES = (process.env.GOOGLE_CLIENT_IDS || process.env.GOOGLE_CLIENT_ID || "")
  .split(",")
  .map((id) => id.trim())
  .filter(Boolean);

/* =====================================
                REGISTER
====================================== */
export const register = async (req, res) => {
  try {
    const {
      first_name,
      middle_name,
      last_name,
      birthdate,
      email,
      phone,
      password,
      barangay,
      street,
      email_code,
      phone_code,
      accepted_terms
    } = req.body;

    // The sign-up form keeps "Continue" disabled until this box is ticked.
    if (accepted_terms !== true) {
      return res.status(400).json({
        error: "Please agree to the Terms of Service and Privacy Policy to create an account.",
        field: "accepted_terms",
      });
    }

    if (
      !String(first_name ?? "").trim() ||
      !String(last_name ?? "").trim() ||
      !String(email ?? "").trim() ||
      typeof password !== "string" ||
      password.length < 8
    ) {
      return res.status(400).json({
        error: "First name, last name, email and a password of at least 8 characters are required",
      });
    }

    // Accounts are for adults only (utils/birthdate.js).
    const birthCheck = checkBirthdate(birthdate);
    if (birthCheck.error) {
      return res.status(400).json({ error: birthCheck.error, field: "birthdate" });
    }
    const validBirthdate = birthCheck.birthdate;

    // PixelPatch only serves Zamboanga City, so every new client starts with an
    // address there (where they live or are staying).
    const homeBarangay = canonicalBarangay(barangay);
    if (!homeBarangay) {
      return res.status(400).json({ error: SERVICE_AREA_MESSAGE, field: "barangay" });
    }

    const cleanEmail = normalizeEmail(email);
    const cleanPhone = normalizePhone(phone);
    if (!cleanPhone) {
      return res.status(400).json({ error: PHONE_MESSAGE, field: "phone" });
    }

    // The email (and phone, once SMS is set up) must be proven with the code
    // from POST /auth/signup/start before the account is created.
    const codeProblem = verifySignupCodes({
      email: cleanEmail,
      phone: cleanPhone,
      emailCode: email_code,
      phoneCode: phone_code,
    });
    if (codeProblem) {
      return res.status(400).json({ error: codeProblem.error, field: codeProblem.field });
    }

    const hashedPassword = await hashPassword(password);

    // The account and its address are saved together or not at all.
    const userId = await withTransaction(async (conn) => {
      const [result] = await conn.query(
        `INSERT INTO users
         (role_id, first_name, middle_name, last_name, birthdate, email, phone, password_hash, photo_url)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
        1,
        String(first_name).trim(),
        // Optional: not everyone has a middle name.
        String(middle_name ?? "").trim() || null,
        String(last_name).trim(),
        // Required for app signups. The column stays nullable because Google
        // accounts give it on the "Finish setting up" screen, and older
        // accounts may have none.
        validBirthdate,
        cleanEmail,
        cleanPhone,
        hashedPassword,
        // Not taken from the sign-up form: photos are set from the profile
        // screen, which only accepts uploaded files (AGENTS.md section 27).
        null,
      ]
      );
      await conn.query(
        `INSERT INTO addresses
         (user_id, country, region, province, city, barangay, street, postal_code, label, is_default, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Home', 1, NOW(), NOW())`,
        [
          result.insertId,
          SERVICE_AREA.country,
          SERVICE_AREA.region,
          SERVICE_AREA.province,
          SERVICE_AREA.city,
          homeBarangay,
          String(street ?? "").trim() || null,
          SERVICE_AREA.postal_code,
        ]
      );
      return result.insertId;
    });

    consumeSignupCodes({ email: cleanEmail, phone: cleanPhone });

    res.json({
      message: "Registration successful",
      user_id: userId
    });
  } catch (err) {
    if (err.code === "ER_DUP_ENTRY") {
      return res.status(409).json({ error: "An account with this email already exists.", field: "email" });
    }
    console.error("register error:", { code: err.code });
    res.status(500).json({ error: "Registration failed. Please try again." });
  }
};

/* =====================================
                  LOGIN
====================================== */

// A bcrypt hash of a random throwaway password, compared against when the email
// has no account so that path takes as long as a real password check.
const dummyPasswordHash = hashPassword(randomUUID());

const dbQuery = (...args) => db.promise().query(...args);

const signToken = (user) =>
  jwt.sign({ id: user.id, role_id: user.role_id }, process.env.JWT_SECRET, { expiresIn: "7d" });

export const login = (req, res) => {
  const { email, password } = req.body;

  db.query(
    `SELECT ${USER_COLUMNS}, password_hash FROM users WHERE email = ? LIMIT 1`,
    [normalizeEmail(email)],
    async (err, result) => {
      if (err) { console.error("auth:", err.code); return res.status(500).json({ error: "Server error" }); }

      // One message for an unknown email and a wrong password, and a password
      // check either way, so neither the reply nor its timing reveals which
      // emails have accounts.
      // Accounts created with Google may have no usable password hash.
      const user = result[0];
      const hasPassword = /^\$2[aby]\$/.test(String(user?.password_hash ?? ""));
      const isMatch = await comparePassword(
        typeof password === "string" ? password : "",
        hasPassword ? user.password_hash : await dummyPasswordHash
      );
      if (!user || !hasPassword || !isMatch)
        return res.status(400).json({ error: "Incorrect email or password." });
      // Only after the password matched, so this doesn't reveal suspended emails.
      if (user.suspended_at) return res.status(403).json({ error: SUSPENDED_MESSAGE, code: SUSPENDED_CODE });

      try {
        const missing = await missingProfile(dbQuery, user);
        res.json({ message: "Login successful", token: signToken(user), user: publicUser(user, missing) });
      } catch (err2) {
        console.error("login error:", { code: err2.code });
        res.status(500).json({ error: "Server error" });
      }
    }
  );
};

/* =====================================
               SESSION
====================================== */
// GET /auth/session — the signed-in user as the database has them now. Used
// when a role changes while signed in (an admin approving a business
// registration), so the app can switch to a token with the new role without
// asking the person to sign out and in again. Also says what the account still
// has to fill in (missing_profile, utils/accountProfile.js).
export const getSession = async (req, res) => {
  try {
    const [[user]] = await dbQuery(`SELECT ${USER_COLUMNS} FROM users WHERE id = ? LIMIT 1`, [req.user.id]);
    if (!user) return res.status(401).json({ error: "Account not found." });
    if (user.suspended_at) return res.status(401).json({ error: SUSPENDED_MESSAGE, code: SUSPENDED_CODE });
    const missing = await missingProfile(dbQuery, user);
    res.json({ token: signToken(user), user: publicUser(user, missing) });
  } catch (err) {
    console.error("getSession error:", { code: err.code });
    res.status(500).json({ error: "Couldn't load your account." });
  }
};

/* =====================================
             GOOGLE LOGIN
====================================== */
// POST /auth/google-login { credential } — signs in, or creates a client
// account on first use. The new account has no password (password_hash ''),
// so it can only sign in with Google until a password is set with "Forgot
// password". Birthday, phone and a Zamboanga City address are asked for next
// on the "Finish setting up" screen (missing_profile).
const GOOGLE_FAILED = "Google sign-in didn't work. Please try again.";

export const googleLogin = async (req, res) => {
  const credential = req.body?.credential;
  if (typeof credential !== "string" || !credential || credential.length > 5000) {
    return res.status(400).json({ error: GOOGLE_FAILED });
  }
  if (!GOOGLE_AUDIENCES.length) {
    console.error("GOOGLE LOGIN: GOOGLE_CLIENT_ID(S) not set");
    return res.status(503).json({ error: "Google sign-in isn't available right now." });
  }

  let payload;
  try {
    const ticket = await client.verifyIdToken({ idToken: credential, audience: GOOGLE_AUDIENCES });
    payload = ticket.getPayload();
  } catch (err) {
    // Never log the token itself.
    console.error("GOOGLE LOGIN: token rejected:", String(err.message ?? "").slice(0, 120));
    return res.status(401).json({ error: GOOGLE_FAILED });
  }

  // Only an address Google has confirmed belongs to this person may sign in
  // to (or create) the PixelPatch account with that email.
  const email = normalizeEmail(payload?.email);
  if (!email || payload.email_verified !== true) {
    return res.status(401).json({
      error: "Your Google account's email isn't verified. Verify it with Google, or sign up with email.",
    });
  }
  if (email.length > 100) return res.status(400).json({ error: "That email address is too long." });

  try {
    const findUser = async () =>
      (await dbQuery(`SELECT ${USER_COLUMNS} FROM users WHERE email = ? LIMIT 1`, [email]))[0][0];

    let user = await findUser();
    let isNew = false;
    if (user?.suspended_at) return res.status(403).json({ error: SUSPENDED_MESSAGE, code: SUSPENDED_CODE });

    if (!user) {
      const name = (value) => String(value ?? "").trim().slice(0, 100);
      const photo = /^https:\/\//i.test(String(payload.picture ?? "")) ? payload.picture : null;
      try {
        await dbQuery(
          `INSERT INTO users (role_id, email, first_name, last_name, photo_url, password_hash)
           VALUES (1, ?, ?, ?, ?, '')`,
          [email, name(payload.given_name || payload.name), name(payload.family_name), photo]
        );
        isNew = true;
      } catch (err) {
        // Two sign-ins at once: the other one created it.
        if (err.code !== "ER_DUP_ENTRY") throw err;
      }
      user = await findUser();
    }

    const missing = await missingProfile(dbQuery, user);
    res.json({
      message: "Google sign-in successful",
      token: signToken(user),
      user: publicUser(user, missing),
      is_new: isNew,
    });
  } catch (err) {
    console.error("GOOGLE LOGIN error:", { code: err.code });
    res.status(500).json({ error: GOOGLE_FAILED });
  }
};

/* =====================================
          FINISH SETTING UP
====================================== */
// POST /auth/complete-profile { birthdate?, phone?, barangay?, street? }
// Fills in what missing_profile lists, and only that: details already on the
// account are changed from the profile and address screens, not here.
export const completeProfile = async (req, res) => {
  try {
    const [[user]] = await dbQuery(`SELECT ${USER_COLUMNS} FROM users WHERE id = ? LIMIT 1`, [req.user.id]);
    if (!user) return res.status(401).json({ error: "Account not found." });
    const missing = await missingProfile(dbQuery, user);
    if (!missing.length) return res.json({ user: publicUser(user, []) });

    const { birthdate, phone, barangay, street } = req.body ?? {};
    let birth = null;
    let cleanPhone = null;
    let homeBarangay = null;
    if (missing.includes("birthdate")) {
      const check = checkBirthdate(birthdate);
      if (check.error) return res.status(400).json({ error: check.error, field: "birthdate" });
      birth = check.birthdate;
    }
    if (missing.includes("phone")) {
      cleanPhone = normalizePhone(phone);
      if (!cleanPhone) return res.status(400).json({ error: PHONE_MESSAGE, field: "phone" });
    }
    if (missing.includes("address")) {
      homeBarangay = canonicalBarangay(barangay);
      if (!homeBarangay) return res.status(400).json({ error: SERVICE_AREA_MESSAGE, field: "barangay" });
    }

    const updated = await withTransaction(async (conn) => {
      const q = (...args) => conn.query(...args);
      if (birth) await q("UPDATE users SET birthdate = ? WHERE id = ? AND birthdate IS NULL", [birth, user.id]);
      if (cleanPhone) {
        await q("UPDATE users SET phone = ? WHERE id = ? AND (phone IS NULL OR TRIM(phone) = '')", [
          cleanPhone,
          user.id,
        ]);
      }
      if (homeBarangay) {
        // The new Zamboanga City address becomes the default one.
        await q("UPDATE addresses SET is_default = 0 WHERE user_id = ?", [user.id]);
        await q(
          `INSERT INTO addresses
           (user_id, country, region, province, city, barangay, street, postal_code, label, is_default, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Home', 1, NOW(), NOW())`,
          [
            user.id,
            SERVICE_AREA.country,
            SERVICE_AREA.region,
            SERVICE_AREA.province,
            SERVICE_AREA.city,
            homeBarangay,
            String(street ?? "").trim() || null,
            SERVICE_AREA.postal_code,
          ]
        );
      }
      const [[fresh]] = await q(`SELECT ${USER_COLUMNS} FROM users WHERE id = ? LIMIT 1`, [user.id]);
      return { fresh, missing: await missingProfile(q, fresh) };
    });

    res.json({ user: publicUser(updated.fresh, updated.missing) });
  } catch (err) {
    console.error("completeProfile error:", { code: err.code });
    res.status(500).json({ error: "Couldn't save your details. Please try again." });
  }
};

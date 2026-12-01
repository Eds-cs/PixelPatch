// utils/accountDeletion.js
//
// Deleting your own account (agreed 2026-12-01: only the account owner can,
// from Settings). The users row can't simply be removed: repairs, payments,
// reviews, disputes and chats belong to the shops too and point at it. So the
// account is anonymised instead:
//
//   removed   password, phone, birthday, photo, saved addresses and devices
//             not used by a repair, AI assistant chats, notifications
//   replaced  name -> "Deleted user", email -> deleted-<id>@deleted.invalid
//             (frees the real email for a new sign-up)
//   kept      repairs, payments, reviews, disputes, warranty claims and chat
//             messages, now shown as "Deleted user"; the barangay and device
//             model those repairs used
//   blocked   sign-in and every existing session (users.deleted_at, checked
//             by utils/accountStatus.js)
//
// Refused while anything is unfinished (deletionBlockers).
import fs from "fs";
import path from "path";

import db from "../config/db.js";
import { withTransaction } from "./transaction.js";
import { forgetAccountStatus } from "./accountStatus.js";

const DISPUTE_DAYS = 7;
const q = (...args) => db.promise().query(...args);

const dateText = (value) =>
  new Date(value).toLocaleDateString("en-PH", { month: "long", day: "numeric", year: "numeric", timeZone: "Asia/Manila" });

/**
 * What stops this account from being deleted now: [{ code, message }].
 * Empty when it can be deleted.
 */
export async function deletionBlockers(userId) {
  const blockers = [];
  const [[user]] = await q("SELECT role_id, deleted_at FROM users WHERE id = ?", [userId]);
  if (!user || user.deleted_at) return [{ code: "GONE", message: "This account no longer exists." }];
  if (Number(user.role_id) === 2) {
    return [{ code: "ADMIN", message: "Admin accounts can't be deleted from the app." }];
  }

  const [shops] = await q("SELECT name, is_verified FROM shops WHERE user_id = ?", [userId]);
  if (shops.length) {
    blockers.push({
      code: "SHOP_OWNER",
      message: `You own ${shops.length === 1 ? `the shop "${shops[0].name}"` : `${shops.length} shops`} on PixelPatch${
        shops.some((s) => !Number(s.is_verified)) ? " (or have a shop application)" : ""
      }. Contact PixelPatch through the Help page to close it before deleting your account.`,
    });
  }

  const [[member]] = await q(
    `SELECT s.name FROM shop_employees e JOIN shops s ON s.id = e.shop_id WHERE e.user_id = ? LIMIT 1`,
    [userId]
  );
  if (member) {
    blockers.push({
      code: "SHOP_MEMBER",
      message: `You're a member of ${member.name}. Ask the shop owner to remove your access first.`,
    });
  }

  // Not finished: still going, not rejected, not cancelled by the client.
  const [open] = await q(
    `SELECT id FROM service_requests
     WHERE client_id = ? AND status <> 'COMPLETED' AND decision <> 'REJECTED'
       AND (client_approved IS NULL OR client_approved <> 0)
     ORDER BY id`,
    [userId]
  );
  if (open.length) {
    blockers.push({
      code: "OPEN_REPAIRS",
      message: `You have ${open.length === 1 ? "a repair" : `${open.length} repairs`} in progress (${open
        .slice(0, 5)
        .map((r) => `#${r.id}`)
        .join(", ")}). Finish or cancel ${open.length === 1 ? "it" : "them"} first.`,
    });
  }

  // The dispute period after completion (business rule 6).
  const [[recent]] = await q(
    `SELECT id, completed_at FROM service_requests
     WHERE client_id = ? AND status = 'COMPLETED' AND completed_at > NOW() - INTERVAL ${DISPUTE_DAYS} DAY
     ORDER BY completed_at DESC LIMIT 1`,
    [userId]
  );
  if (recent) {
    const until = new Date(new Date(recent.completed_at).getTime() + DISPUTE_DAYS * 24 * 60 * 60 * 1000);
    blockers.push({
      code: "DISPUTE_PERIOD",
      message: `Repair #${recent.id} was completed recently. You can delete your account after ${dateText(until)}, when its ${DISPUTE_DAYS}-day dispute period ends.`,
    });
  }

  const [[dispute]] = await q(
    "SELECT COUNT(*) AS n FROM disputes WHERE client_id = ? AND status IN ('OPEN', 'SHOP_PROPOSED', 'REJECTED')",
    [userId]
  );
  if (Number(dispute.n)) {
    blockers.push({ code: "OPEN_DISPUTE", message: "You have a dispute that isn't settled yet. Wait for it to be resolved first." });
  }

  const [[claim]] = await q(
    "SELECT COUNT(*) AS n FROM warranty_claims WHERE client_id = ? AND status IN ('OPEN', 'ESCALATED')",
    [userId]
  );
  if (Number(claim.n)) {
    blockers.push({ code: "OPEN_CLAIM", message: "You have a warranty claim waiting for an answer. Wait for it to be settled first." });
  }

  return blockers;
}

// "/uploads/abc.png" -> absolute path inside uploads/, or null. Never private files.
function uploadedFile(url) {
  const match = /^\/uploads\/([A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)?)$/.exec(String(url ?? ""));
  if (!match || match[1].startsWith("private") || match[1].includes("..")) return null;
  const root = path.resolve("uploads");
  const file = path.resolve(root, match[1]);
  return file.startsWith(root + path.sep) ? file : null;
}

/**
 * Anonymises the account (see the top of this file). Call deletionBlockers
 * first. Returns true when it was deleted now.
 */
export async function deleteAccount(userId) {
  const photos = await withTransaction(async (conn) => {
    const [[user]] = await conn.query("SELECT id, email, photo_url, deleted_at FROM users WHERE id = ? FOR UPDATE", [userId]);
    if (!user || user.deleted_at) return null;
    const files = [user.photo_url];

    // Devices: delete the ones no repair used; strip the rest to brand/model.
    const [devices] = await conn.query(
      `SELECT d.id, d.photo_url, EXISTS (SELECT 1 FROM service_requests sr WHERE sr.device_id = d.id) AS used
       FROM devices d WHERE d.user_id = ?`,
      [userId]
    );
    const unused = devices.filter((d) => !Number(d.used)).map((d) => d.id);
    files.push(...devices.map((d) => d.photo_url));
    if (unused.length) await conn.query("DELETE FROM devices WHERE id IN (?)", [unused]);
    await conn.query(
      `UPDATE devices
       SET name = COALESCE(NULLIF(TRIM(CONCAT_WS(' ', brand, model)), ''), 'Device'),
           serial_number = '', specs = NULL, photo_url = NULL
       WHERE user_id = ?`,
      [userId]
    );

    // Addresses: delete the ones nothing uses; keep only the area of the rest.
    await conn.query(
      `DELETE a FROM addresses a
       WHERE a.user_id = ?
         AND NOT EXISTS (SELECT 1 FROM service_requests sr WHERE sr.pickup_address_id = a.id)
         AND NOT EXISTS (SELECT 1 FROM warranty_claims wc WHERE wc.pickup_address_id = a.id)
         AND NOT EXISTS (SELECT 1 FROM shops s WHERE s.address_id = a.id)`,
      [userId]
    );
    await conn.query(
      `UPDATE addresses SET user_id = NULL, street = NULL, label = NULL, latitude = NULL, longitude = NULL,
              is_default = 0, updated_at = NOW()
       WHERE user_id = ?`,
      [userId]
    );

    // AI assistant chats (ai_usage keeps only counts, no text).
    await conn.query(
      "DELETE m FROM ai_messages m JOIN ai_conversations c ON c.id = m.conversation_id WHERE c.user_id = ?",
      [userId]
    );
    await conn.query("DELETE FROM ai_conversations WHERE user_id = ?", [userId]);
    await conn.query("DELETE FROM notifications WHERE user_id = ?", [userId]);
    await conn.query("DELETE FROM activity_logs WHERE user_id = ?", [userId]);
    await conn.query("DELETE FROM auth_sessions WHERE user_id = ?", [userId]);

    // Open shop invites sent to this email.
    await conn.query(
      "UPDATE shop_employees SET invite_email = NULL, invited_at = NULL WHERE user_id IS NULL AND invite_email = ?",
      [String(user.email).toLowerCase()]
    );

    await conn.query(
      `UPDATE users
       SET first_name = 'Deleted', middle_name = NULL, last_name = 'user', suffix = NULL,
           email = ?, phone = NULL, birthdate = NULL, photo_url = NULL, password_hash = '',
           deleted_at = NOW()
       WHERE id = ?`,
      [`deleted-${user.id}@deleted.invalid`, user.id]
    );
    return files;
  });
  if (!photos) return false;

  forgetAccountStatus(userId);
  // Best effort, after the database change: a file left behind is only disk space.
  for (const file of photos.map(uploadedFile).filter(Boolean)) {
    fs.promises.unlink(file).catch(() => {});
  }
  return true;
}

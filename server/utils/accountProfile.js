// utils/accountProfile.js
//
// What a client account still has to give before using PixelPatch. Email
// sign-up collects all of it; Google sign-in (and some older accounts) don't,
// so the app shows a "Finish setting up" screen (app/complete-profile.jsx)
// until this list is empty. Business and admin accounts are not affected.
import { isInServiceArea } from "./serviceArea.js";

const CLIENT_ROLE = 1;

/** The user's details as the app gets them (never the password hash). */
export const USER_COLUMNS =
  "id, role_id, first_name, middle_name, last_name, email, phone, birthdate, photo_url, password_hash <> '' AS has_password, suspended_at, deleted_at";

/**
 * ["birthdate", "phone", "address"], or the ones of those still missing.
 * `query` is db.promise().query or a transaction connection's query.
 */
export async function missingProfile(query, user) {
  if (!user || Number(user.role_id) !== CLIENT_ROLE) return [];
  const missing = [];
  if (!user.birthdate) missing.push("birthdate");
  if (!String(user.phone ?? "").trim()) missing.push("phone");
  const [addresses] = await query(
    "SELECT barangay, city, province FROM addresses WHERE user_id = ?",
    [user.id]
  );
  if (!addresses.some(isInServiceArea)) missing.push("address");
  return missing;
}

/** The user object sent to the app. */
export function publicUser(user, missing = []) {
  return {
    id: user.id,
    role_id: user.role_id,
    first_name: user.first_name,
    middle_name: user.middle_name,
    last_name: user.last_name,
    email: user.email,
    phone: user.phone,
    photo_url: user.photo_url,
    // false for Google accounts that never set one (Forgot password sets it).
    has_password: Boolean(Number(user.has_password ?? 1)),
    missing_profile: missing,
  };
}

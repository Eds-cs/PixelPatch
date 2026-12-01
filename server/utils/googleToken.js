// utils/googleToken.js
// Checks a Google ID token from the app (Google sign-in, and confirming
// account deletion for accounts that have no password).
//
// Google issues a separate OAuth client ID per platform (web, iOS, Android),
// and an ID token's `aud` claim is whichever ID requested it. GOOGLE_CLIENT_IDS
// is a comma-separated allow-list; it falls back to GOOGLE_CLIENT_ID.
import { OAuth2Client } from "google-auth-library";

const client = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

const audiences = () =>
  (process.env.GOOGLE_CLIENT_IDS || process.env.GOOGLE_CLIENT_ID || "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);

export const googleConfigured = () => audiences().length > 0;

/**
 * { email } (lowercase) for a valid token whose email Google has verified,
 * or { error: "INVALID" | "UNVERIFIED" | "NOT_CONFIGURED" }. Never logs the token.
 */
export async function verifyGoogleCredential(credential) {
  if (!googleConfigured()) return { error: "NOT_CONFIGURED" };
  if (typeof credential !== "string" || !credential || credential.length > 5000) return { error: "INVALID" };
  let payload;
  try {
    const ticket = await client.verifyIdToken({ idToken: credential, audience: audiences() });
    payload = ticket.getPayload();
  } catch (err) {
    console.error("Google token rejected:", String(err.message ?? "").slice(0, 120));
    return { error: "INVALID" };
  }
  const email = String(payload?.email ?? "").trim().toLowerCase();
  if (!email || payload.email_verified !== true) return { error: "UNVERIFIED" };
  return { email, payload };
}

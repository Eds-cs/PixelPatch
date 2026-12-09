import nodemailer from "nodemailer";
import dotenv from "dotenv";
dotenv.config();

// Sends as PixelPatch's own no-reply account, never a personal one (a
// personal Gmail shows its owner's name and photo in the inbox).
//
//   EMAIL_USER, EMAIL_PASS   the account's sign-in (for Gmail: an app password)
//   EMAIL_HOST               the provider's SMTP server, e.g. smtp.zoho.com or
//                            smtp-relay.brevo.com. Not set = Gmail.
//   EMAIL_PORT               optional, default 587 (465 = SSL)
//   EMAIL_FROM               optional sender address when it differs from
//                            EMAIL_USER, e.g. noreply@your-domain
//   EMAIL_FROM_NAME          optional, default "PixelPatch"
const auth = { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS };
const host = String(process.env.EMAIL_HOST || "").trim();
const port = Number(process.env.EMAIL_PORT) || 587;

export const transporter = nodemailer.createTransport(
  host ? { host, port, secure: port === 465, auth } : { service: "gmail", auth }
);

/**
 * The sender every email uses: "PixelPatch" <EMAIL_FROM or EMAIL_USER>, so
 * inboxes show the app's name instead of the address.
 */
export function mailFrom() {
  const name = String(process.env.EMAIL_FROM_NAME || "PixelPatch").replace(/["<>]/g, "").trim() || "PixelPatch";
  const address = String(process.env.EMAIL_FROM || process.env.EMAIL_USER || "").replace(/["<>\s]/g, "");
  return `"${name}" <${address}>`;
}

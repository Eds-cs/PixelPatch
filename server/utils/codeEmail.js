// utils/codeEmail.js
//
// The one-time code emails (sign-up, password reset, business email), all in
// one design: the code in the subject line (readable from the notification)
// and shown large in the email, with a plain-text copy for email apps that
// don't show HTML. Email HTML needs tables and inline styles: many apps
// (Gmail, Outlook) ignore <style> blocks and modern CSS.

const TEAL = "#0F766E";
const TEXT = "#0F1F1E";
const MUTED = "#52635F";

const PURPOSES = {
  SIGNUP: {
    subject: (code) => `${code} is your PixelPatch verification code`,
    heading: "Confirm your email",
    lead: "Enter this code in PixelPatch to finish creating your account.",
    ignore: "If you didn't try to sign up for PixelPatch, you can ignore this email.",
  },
  PASSWORD_RESET: {
    subject: (code) => `${code} is your PixelPatch password reset code`,
    heading: "Reset your password",
    lead: "Enter this code in PixelPatch to choose a new password.",
    ignore: "If you didn't ask to reset your password, ignore this email and your password will stay the same.",
  },
  BUSINESS_EMAIL: {
    subject: (code) => `${code} is your PixelPatch business email code`,
    heading: "Confirm your shop's email",
    lead: "Enter this code in your PixelPatch shop registration to confirm this email address.",
    ignore: "If you didn't register a shop on PixelPatch, you can ignore this email.",
  },
};

const escapeHtml = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/**
 * { subject, text, html } for a code email.
 * purpose: "SIGNUP" | "PASSWORD_RESET" | "BUSINESS_EMAIL"; name: first name (optional).
 */
export function codeEmail({ purpose, code, name, minutes = 10 }) {
  const p = PURPOSES[purpose];
  if (!p) throw new Error(`Unknown code email: ${purpose}`);
  const greeting = name ? `Hi ${String(name).trim()},` : "Hi,";
  const expires = `This code expires in ${minutes} minutes.`;
  const never = "PixelPatch will never ask you for this code. Don't share it with anyone, including shops.";

  const text = [greeting, "", `${p.lead}`, "", `Your code: ${code}`, "", expires, "", p.ignore, never, "", "PixelPatch, Zamboanga City"].join("\n");

  // Spaced digits are easier to read; the plain code is also in the subject.
  const spaced = String(code).split("").join("&#8202;");
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>${escapeHtml(p.subject(code))}</title>
</head>
<body style="margin:0;padding:0;background:#F1F5F5;">
<div style="display:none;max-height:0;overflow:hidden;">${escapeHtml(`${p.lead} ${expires}`)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F1F5F5;">
  <tr><td align="center" style="padding:32px 16px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#FFFFFF;border:1px solid #E2E8E8;border-radius:16px;">
      <tr><td style="padding:32px 32px 8px 32px;font-family:Segoe UI,Helvetica,Arial,sans-serif;">
        <div style="font-size:22px;font-weight:800;color:${TEXT};">Pixel<span style="color:${TEAL};">Patch</span></div>
      </td></tr>
      <tr><td style="padding:16px 32px 0 32px;font-family:Segoe UI,Helvetica,Arial,sans-serif;">
        <h1 style="margin:0 0 12px 0;font-size:20px;line-height:28px;color:${TEXT};">${escapeHtml(p.heading)}</h1>
        <p style="margin:0 0 4px 0;font-size:15px;line-height:22px;color:${TEXT};">${escapeHtml(greeting)}</p>
        <p style="margin:0;font-size:15px;line-height:22px;color:${MUTED};">${escapeHtml(p.lead)}</p>
      </td></tr>
      <tr><td align="center" style="padding:24px 32px;">
        <div style="display:inline-block;padding:16px 28px;background:#F0FDFA;border:1px solid #99F6E4;border-radius:12px;font-family:Consolas,Menlo,monospace;font-size:34px;font-weight:700;letter-spacing:8px;color:${TEAL};">${spaced}</div>
        <p style="margin:12px 0 0 0;font-family:Segoe UI,Helvetica,Arial,sans-serif;font-size:13px;color:${MUTED};">${escapeHtml(expires)}</p>
      </td></tr>
      <tr><td style="padding:0 32px 28px 32px;font-family:Segoe UI,Helvetica,Arial,sans-serif;">
        <p style="margin:0 0 8px 0;font-size:13px;line-height:20px;color:${MUTED};">${escapeHtml(p.ignore)}</p>
        <p style="margin:0;font-size:13px;line-height:20px;color:${MUTED};"><strong style="color:${TEXT};">Keep it private.</strong> ${escapeHtml(never)}</p>
      </td></tr>
    </table>
    <p style="margin:16px 0 0 0;font-family:Segoe UI,Helvetica,Arial,sans-serif;font-size:12px;color:#8A9B98;">PixelPatch &middot; Device repairs in Zamboanga City</p>
  </td></tr>
</table>
</body>
</html>`;

  return { subject: p.subject(code), text, html };
}

// utils/emailChecks.js
// Stricter email checks for business registration and client sign-up: a real-looking address,
// not a throwaway inbox, on a domain that can receive mail. The one-time code
// (utils/businessEmailVerification.js) then proves the applicant reads it.
import dns from "dns";

const EMAIL_RE = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

// Common disposable / temporary inbox services. Not exhaustive: the code is
// what really proves the inbox; this only refuses the obvious ones early.
const DISPOSABLE_DOMAINS = new Set([
  "mailinator.com", "mailinator.net", "mailinator.org", "guerrillamail.com", "guerrillamail.net",
  "guerrillamail.org", "guerrillamail.biz", "guerrillamailblock.com", "sharklasers.com", "grr.la",
  "pokemail.net", "spam4.me", "10minutemail.com", "10minutemail.net", "10minemail.com",
  "temp-mail.org", "temp-mail.io", "tempmail.com", "tempmail.net", "tempmailo.com", "tempmail.plus",
  "tempr.email", "tmpmail.org", "tmpmail.net", "tmail.ws", "throwawaymail.com", "trashmail.com",
  "trashmail.net", "trashmail.de", "yopmail.com", "yopmail.net", "yopmail.fr", "cool.fr.nf",
  "jetable.fr.nf", "nospam.ze.tc", "nomail.xl.cx", "mega.zik.dj", "speed.1s.fr", "courriel.fr.nf",
  "moncourrier.fr.nf", "monemail.fr.nf", "monmail.fr.nf", "getnada.com", "nada.email", "dispostable.com",
  "maildrop.cc", "mailnesia.com", "mintemail.com", "mohmal.com", "mailcatch.com", "fakeinbox.com",
  "fakemail.net", "emailondeck.com", "33mail.com", "spamgourmet.com", "mytemp.email", "burnermail.io",
  "inboxkitten.com", "mailpoof.com", "dropmail.me", "emailfake.com", "email-fake.com", "fakemailgenerator.com",
  "luxusmail.org", "minuteinbox.com", "moakt.com", "tempinbox.com", "discard.email", "spambox.us",
  "mailsac.com", "harakirimail.com", "byom.de", "trbvm.com", "1secmail.com", "1secmail.net", "1secmail.org",
  "esiix.com", "wwjmp.com", "xojxe.com", "yoggm.com", "vjuum.com", "laafd.com", "txcct.com",
  "rteet.com", "dpptd.com", "kzccv.com", "qiott.com", "wuuvo.com", "icznn.com", "ezztt.com",
  "example.com", "example.net", "example.org", "test.com", "invalid", "localhost",
]);

export const normalizeEmail = (value) => String(value ?? "").trim().toLowerCase();

const domainOf = (email) => email.slice(email.lastIndexOf("@") + 1);

function isDisposable(domain) {
  const parts = domain.split(".");
  // Match the domain and its parents (a.b.mailinator.com -> mailinator.com).
  for (let i = 0; i < parts.length - 1; i += 1) {
    if (DISPOSABLE_DOMAINS.has(parts.slice(i).join("."))) return true;
  }
  return DISPOSABLE_DOMAINS.has(parts[parts.length - 1]);
}

// Does the domain accept mail? true / false, or null if DNS couldn't answer
// (then we don't block: the code will still have to arrive).
async function domainReceivesMail(domain) {
  const lookup = (fn) =>
    Promise.race([fn(domain), new Promise((_, reject) => setTimeout(() => reject(Object.assign(new Error("timeout"), { code: "ETIMEOUT" })), 5000))]);
  try {
    const mx = await lookup(dns.promises.resolveMx);
    if (mx.some((record) => record.exchange && record.exchange !== ".")) return true;
  } catch (err) {
    // ENOTFOUND: the domain doesn't exist at all, so it can't receive mail.
    if (err.code === "ENOTFOUND") return false;
    if (!["ENODATA", "ENOTIMP"].includes(err.code)) return null;
  }
  // No MX record: mail falls back to the domain's own address.
  try {
    const a = await lookup(dns.promises.resolve4);
    return a.length > 0;
  } catch (err) {
    return ["ENOTFOUND", "ENODATA"].includes(err.code) ? false : null;
  }
}

async function emailProblem(value, { missing, example, disposable }) {
  const email = normalizeEmail(value);
  if (!email) return missing;
  if (email.length > 100 || !EMAIL_RE.test(email)) return `Enter a valid email address, like ${example}.`;
  const domain = domainOf(email);
  if (isDisposable(domain)) return disposable;
  if ((await domainReceivesMail(domain)) === false) {
    return `"${domain}" can't receive email. Check the spelling of the address.`;
  }
  return null;
}

/** null when the address is acceptable, otherwise the reason to show. */
export function businessEmailProblem(value) {
  return emailProblem(value, {
    missing: "Enter the business email address.",
    example: "shop@gmail.com",
    disposable: "Temporary or disposable email addresses can't be used. Use an email your shop checks.",
  });
}

export const BUSINESS_EMAIL_TAKEN_MESSAGE =
  "This email is already used by another shop or PixelPatch account. Use an email that belongs to your shop.";

/**
 * Is this business email already used by a shop (verified or waiting for
 * approval), or by another person's account? The applicant's own account
 * email is allowed, like their own phone number (utils/phone.js). Asked for
 * 2026-12-09. `db` may be the pool or a transaction connection.
 */
export async function businessEmailTaken(db, email, userId) {
  const normalized = normalizeEmail(email);
  if (!normalized) return false;
  // The callback pool needs .promise(); a transaction connection is already promise-style.
  const isCallbackPool = typeof db.getConnection === "function" && typeof db.promise === "function";
  const run = (sql, params) => (isCallbackPool ? db.promise().query(sql, params) : db.query(sql, params));
  const [[row]] = await run(
    `SELECT
       (SELECT COUNT(*) FROM shops WHERE LOWER(TRIM(email)) = ?) AS shops,
       (SELECT COUNT(*) FROM users WHERE id <> ? AND LOWER(TRIM(email)) = ?) AS users`,
    [normalized, userId, normalized]
  );
  return Number(row.shops) > 0 || Number(row.users) > 0;
}

/** The same checks for a person's own account (client sign-up). */
export function accountEmailProblem(value) {
  return emailProblem(value, {
    missing: "Enter your email address.",
    example: "juan@gmail.com",
    disposable: "Temporary or disposable email addresses can't be used. Use an email you check.",
  });
}

// npm --prefix server run mail:check
// Signs in to the email account in server/.env (EMAIL_*) and prints the
// sender address. Sends nothing. Never prints the password.
import { transporter, mailFrom } from "../config/mail.js";

const via = process.env.EMAIL_HOST ? `${process.env.EMAIL_HOST}:${Number(process.env.EMAIL_PORT) || 587}` : "Gmail";
try {
  await transporter.verify();
  console.log(`OK: signed in through ${via}. Emails will come from ${mailFrom()}.`);
} catch (err) {
  console.error(`Couldn't sign in through ${via}: ${err.code || ""} ${err.response || err.message}`.trim());
  process.exitCode = 1;
}

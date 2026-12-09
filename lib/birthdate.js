// lib/birthdate.js
// Birthdays and the minimum age (18). Keep in sync with server/utils/birthdate.js.

export const MIN_AGE = 18;
// The picker only offers the last 100 years (asked 2026-12-09: "only display
// relevant years"); the server refuses earlier dates too.
export const MAX_AGE = 100;
export const EARLIEST_BIRTHDAY = `${new Date().getFullYear() - MAX_AGE}-01-01`;
export const UNDER_AGE_MESSAGE = `You must be at least ${MIN_AGE} years old to use PixelPatch.`;

const pad = (n) => String(n).padStart(2, "0");

/** Today's date in the Philippines (UTC+8) as { year, month, day }. */
function todayInManila(now = new Date()) {
  const local = new Date(now.getTime() + 8 * 60 * 60 * 1000);
  return { year: local.getUTCFullYear(), month: local.getUTCMonth() + 1, day: local.getUTCDate() };
}

/** Whole years from a "YYYY-MM-DD" birthday to today. */
export function ageOn(birthdate, now = new Date()) {
  const [year, month, day] = String(birthdate).split("-").map(Number);
  const today = todayInManila(now);
  let age = today.year - year;
  if (today.month < month || (today.month === month && today.day < day)) age -= 1;
  return age;
}

/** The latest birthday of someone who is 18 today, for the date picker. */
export function latestAdultBirthday(now = new Date()) {
  const today = todayInManila(now);
  // Feb 29 has no match in most years: Feb 28 keeps it on the safe side.
  const day = today.month === 2 && today.day === 29 ? 28 : today.day;
  return `${today.year - MIN_AGE}-${pad(today.month)}-${pad(day)}`;
}

/** The message to show for a birthday, or null when it's fine. */
export function birthdateProblem(value) {
  if (!value) return "Enter your birthday.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return "Please enter a valid birthday.";
  if (ageOn(value) < MIN_AGE) return UNDER_AGE_MESSAGE;
  return null;
}

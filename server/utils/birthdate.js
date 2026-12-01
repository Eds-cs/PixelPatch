// utils/birthdate.js
//
// Birthdays and the minimum age. PixelPatch accounts are for adults only
// (agreed 2026-12-01). Keep in sync with lib/birthdate.js.

export const MIN_AGE = 18;

export const BIRTHDATE_MESSAGE = "Please enter a valid birthday.";
export const UNDER_AGE_MESSAGE = `You must be at least ${MIN_AGE} years old to use PixelPatch.`;

/*
  Accepts "YYYY-MM-DD" for a real calendar day between 1900 and today.
  Returns the normalized string, or null when it is missing or invalid.
*/
export function parseBirthdate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? "").trim());
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  const isRealDay =
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  if (!isRealDay || year < 1900 || date > new Date()) return null;
  return `${match[1]}-${match[2]}-${match[3]}`;
}

/** Whole years between a "YYYY-MM-DD" birthday and today (Philippine time). */
export function ageOn(birthdate, today = new Date()) {
  // The day in the Philippines (UTC+8), so a birthday counts from local midnight.
  const local = new Date(today.getTime() + 8 * 60 * 60 * 1000);
  const [year, month, day] = birthdate.split("-").map(Number);
  let age = local.getUTCFullYear() - year;
  const beforeBirthday =
    local.getUTCMonth() + 1 < month || (local.getUTCMonth() + 1 === month && local.getUTCDate() < day);
  if (beforeBirthday) age -= 1;
  return age;
}

/**
 * { birthdate } when the value is a valid birthday of someone old enough,
 * otherwise { error }.
 */
export function checkBirthdate(value) {
  const birthdate = parseBirthdate(value);
  if (!birthdate) return { error: BIRTHDATE_MESSAGE };
  if (ageOn(birthdate) < MIN_AGE) return { error: UNDER_AGE_MESSAGE };
  return { birthdate };
}

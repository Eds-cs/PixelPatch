// server/utils/preferredDate.js
// A repair request's preferred date: today up to PREFERRED_DATE_MAX_DAYS ahead,
// counted in Philippine time (the server itself may run in UTC). Agreed
// 2026-12-03. Mirror: lib/preferredDate.js (the app's date picker limits).

export const PREFERRED_DATE_MAX_DAYS = 30;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// "YYYY-MM-DD" for a moment, as a calendar date in Manila.
const manilaDate = (moment) => moment.toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });

/** { min, max } as "YYYY-MM-DD", for today in the Philippines. */
export function preferredDateRange(now = new Date()) {
  const later = new Date(now.getTime() + PREFERRED_DATE_MAX_DAYS * 24 * 60 * 60 * 1000);
  return { min: manilaDate(now), max: manilaDate(later) };
}

/** An error message, or null when the date is fine. */
export function preferredDateProblem(value, now = new Date()) {
  // Exactly YYYY-MM-DD: nothing after the date (it is saved as sent).
  const date = String(value ?? "").trim();
  if (!DATE_RE.test(date)) return "Choose a preferred date.";
  // A real calendar day (not 2026-02-31).
  const [year, month, day] = date.split("-").map(Number);
  const real = new Date(Date.UTC(year, month - 1, day));
  if (real.getUTCFullYear() !== year || real.getUTCMonth() !== month - 1 || real.getUTCDate() !== day) {
    return "Choose a preferred date.";
  }
  const { min, max } = preferredDateRange(now);
  if (date < min) return "Choose today or a later date.";
  if (date > max) return `Choose a date within the next ${PREFERRED_DATE_MAX_DAYS} days.`;
  return null;
}

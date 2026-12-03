// lib/preferredDate.js
// A repair request's preferred date: today up to PREFERRED_DATE_MAX_DAYS
// ahead, in Philippine time. Mirror of server/utils/preferredDate.js (the
// server refuses dates outside it).

export const PREFERRED_DATE_MAX_DAYS = 30;

// The phone's own date if its JavaScript engine can't do time zones (the
// people using PixelPatch are in the Philippines anyway).
function manilaDate(moment) {
  try {
    const text = moment.toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  } catch {
    // fall through
  }
  const pad = (n) => String(n).padStart(2, "0");
  return `${moment.getFullYear()}-${pad(moment.getMonth() + 1)}-${pad(moment.getDate())}`;
}

/** { min, max } as "YYYY-MM-DD", for today in the Philippines. */
export function preferredDateRange(now = new Date()) {
  const later = new Date(now.getTime() + PREFERRED_DATE_MAX_DAYS * 24 * 60 * 60 * 1000);
  return { min: manilaDate(now), max: manilaDate(later) };
}

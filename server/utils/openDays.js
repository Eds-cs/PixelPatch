// server/utils/openDays.js
// The days a shop is open (since 2026-12-04, shops.open_days "Mon,Wed,Fri";
// older shops: days_from .. days_to, "Monday" or "Mon", may wrap round the
// week). Keep in sync with lib/openDays.js.

export const DAY_KEYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** "monday" / "Mon" -> 0..6 (Mon = 0), or -1. */
function dayIndex(value) {
  const key = String(value ?? "").trim().slice(0, 3).toLowerCase();
  return DAY_KEYS.findIndex((d) => d.toLowerCase() === key);
}

/** A list of day keys from user input ("Mon,Wed" or ["Mon","Wed"]), week order, no repeats; null if unreadable. */
export function parseOpenDaysInput(value) {
  const parts = Array.isArray(value) ? value : String(value ?? "").split(",");
  const indexes = new Set();
  for (const part of parts) {
    if (!String(part).trim()) continue;
    const i = dayIndex(part);
    if (i < 0) return null;
    indexes.add(i);
  }
  return indexes.size ? [...indexes].sort((a, b) => a - b).map((i) => DAY_KEYS[i]) : null;
}

/** The shop's open days as indexes 0..6 (Mon = 0); empty when unknown. */
export function openDayIndexes(shop) {
  const listed = parseOpenDaysInput(shop?.open_days);
  if (listed) return listed.map((d) => DAY_KEYS.indexOf(d));
  const from = dayIndex(shop?.days_from);
  const to = dayIndex(shop?.days_to);
  if (from < 0 || to < 0) return [];
  const days = [];
  for (let i = from; ; i = (i + 1) % 7) {
    days.push(i);
    if (i === to || days.length === 7) break;
  }
  return days.sort((a, b) => a - b);
}

/** Is the shop open on this JavaScript Date.getDay() (0 = Sunday)? */
export function isOpenOnJsDay(shop, jsDay) {
  const days = openDayIndexes(shop);
  return days.includes((jsDay + 6) % 7);
}

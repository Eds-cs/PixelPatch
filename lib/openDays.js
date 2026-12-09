// lib/openDays.js
// The days a shop is open (shops.open_days "Mon,Wed,Fri"; older shops:
// days_from .. days_to). Keep in sync with server/utils/openDays.js.

export const DAY_KEYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function dayIndex(value) {
  const key = String(value ?? "").trim().slice(0, 3).toLowerCase();
  return DAY_KEYS.findIndex((d) => d.toLowerCase() === key);
}

/** The shop's open days as indexes 0..6 (Mon = 0), week order; empty when unknown. */
export function openDayIndexes(shop) {
  const listed = String(shop?.open_days ?? "").split(",").map(dayIndex).filter((i) => i >= 0);
  if (listed.length) return [...new Set(listed)].sort((a, b) => a - b);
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

/** "Every day", "Mon–Sat", "Mon–Wed, Fri", "Sat, Sun"; null when unknown. */
export function openDaysLabel(shopOrIndexes) {
  const days = Array.isArray(shopOrIndexes) ? [...shopOrIndexes].sort((a, b) => a - b) : openDayIndexes(shopOrIndexes);
  if (!days.length) return null;
  if (days.length === 7) return "Every day";
  const runs = [];
  for (const day of days) {
    const last = runs[runs.length - 1];
    if (last && day === last[1] + 1) last[1] = day;
    else runs.push([day, day]);
  }
  return runs
    .map(([a, b]) => (a === b ? DAY_KEYS[a] : b === a + 1 ? `${DAY_KEYS[a]}, ${DAY_KEYS[b]}` : `${DAY_KEYS[a]}–${DAY_KEYS[b]}`))
    .join(", ");
}

/** Is the shop open on this JavaScript Date.getDay() (0 = Sunday)? */
export function isOpenOnJsDay(shop, jsDay) {
  return openDayIndexes(shop).includes((jsDay + 6) % 7);
}

/** "18:30" -> "6:30 PM" */
export function clockLabel(value) {
  const [h, m] = String(value ?? "").split(":").map(Number);
  if (!Number.isFinite(h)) return "";
  return `${h % 12 || 12}:${String(Number.isFinite(m) ? m : 0).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** Open right now, by the shop's days and hours (the viewer's clock). */
export function isOpenNow(shop, now = new Date()) {
  const opens = String(shop?.open_time ?? "").slice(0, 5);
  const closes = String(shop?.closing_time ?? "").slice(0, 5);
  if (!opens || !closes || !isOpenOnJsDay(shop, now.getDay())) return false;
  const time = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  return time >= opens && time < closes;
}

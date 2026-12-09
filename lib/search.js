// lib/search.js
// Search words the way people type them: everyday words map to the words in
// service names and device types ("cracked" finds screen repairs, "cp" finds
// phones), and filler words ("my", "fix") are skipped. Used by the home page
// and the Services page.

// Everyday words people type, mapped to the words used in service names and
// device categories, so "cracked" finds screen repairs and "cp" finds phones.
export const SEARCH_SYNONYMS = {
  cracked: "screen", crack: "screen", broken: "screen", lcd: "screen", display: "screen", touch: "screen",
  charge: "charging", charger: "charging", charges: "charging", port: "charging",
  wet: "water", liquid: "water", drowned: "water",
  drain: "battery", draining: "battery", drains: "battery", dies: "battery", lowbat: "battery",
  phone: "smartphone", cellphone: "smartphone", cp: "smartphone", mobile: "smartphone", iphone: "smartphone", android: "smartphone",
  pc: "desktop", computer: "desktop", cpu: "desktop",
  ipad: "tablet", tab: "tablet", notebook: "laptop", macbook: "laptop",
  slow: "cleaning", overheating: "cleaning", hot: "cleaning", dusty: "cleaning",
};
const STOP_WORDS = new Set(["my", "the", "a", "an", "is", "it", "won't", "wont", "not", "and", "of", "to", "for", "fix", "repair", "need"]);

/** The search split into terms, each with the words that count as a match. */
export function searchTerms(text) {
  return String(text ?? "")
    .toLowerCase()
    .split(/\s+/)
    .map((word) => word.replace(/[^\p{L}\p{N}]/gu, ""))
    .filter((word) => word && !STOP_WORDS.has(word))
    .map((word) => [word, SEARCH_SYNONYMS[word]].filter(Boolean));
}

/** True when every term (or one of its synonyms) appears in the text. */
export function matchesTerms(haystack, terms) {
  const text = haystack.toLowerCase();
  return terms.every((options) => options.some((word) => text.includes(word)));
}


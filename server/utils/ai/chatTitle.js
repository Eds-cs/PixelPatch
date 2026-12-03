// server/utils/ai/chatTitle.js
// Names an AI assistant conversation from what the user asked, e.g.
// "Phone won't charge after it got wet". No OpenAI call (free and instant).
//
// Titles belong to one account: they never contain a number shared across
// PixelPatch (before 2026-12-03 every chat was "Chat #<database id>", so a
// new account's first chat could be "Chat #41").
//
// Personal details (phone numbers, emails, names, addresses...) are removed
// with the same filter used before text goes to OpenAI.
import { redactPersonalInfo } from "./redact.js";

export const DEFAULT_TITLE = "New chat";
// The rename limit in aiHistoryController (and LIMITS on the app side).
const MAX_LENGTH = 50;

// Titles PixelPatch made up itself, which may be replaced by a better one:
// the default, and the old global numbers ("Chat #41").
const AUTO_TITLE = /^(?:new chat|chat #\d+)$/i;
export const isAutoTitle = (title) => !title || AUTO_TITLE.test(String(title).trim());
// The same test in SQL, on ai_conversations.title (a fixed string, no input).
export const AUTO_TITLE_SQL = "(title IS NULL OR title = '' OR LOWER(TRIM(title)) = 'new chat' OR title REGEXP '^Chat #[0-9]+$')";

// Openings that say nothing about the problem, in English, Tagalog and
// Chavacano. Removed from the start, repeatedly ("Hi po, good morning, ...").
const OPENERS = [
  /^(?:hi|hello|helo|hey|hiya|yo|greetings|good\s+(?:morning|afternoon|evening|day|eve)|morning|maayong\s+(?:buntag|udto|hapon|gabii|adlaw)|magandang\s+(?:umaga|tanghali|hapon|gabi|araw)|kumusta|kamusta|musta|hola|buenas(?:\s+(?:d[ií]as|tardes|noches))?|buenos\s+d[ií]as|ola|sir|ma'?am|maam|miss|boss|bossing|kuya|ate|admin|po|opo|ok(?:ay)?|so|um+|uh+|ahm+|hmm+)\b/iu,
  /^(?:please|pls|plz|paki|pakitulong|patulong(?:\s+(?:po|naman|lang))*|tulong(?:\s+(?:po|naman|lang))*|help(?:\s+me)?|question|tanong(?:\s+(?:lang|ko|po))*|ask\s+(?:lang|ko|po)|pregunta)\b/iu,
  /^(?:can|could|would)\s+you\s+(?:please\s+)?(?:help\s+me(?:\s+(?:with|fix|on))?|tell\s+me|check)\b/iu,
  /^i\s+(?:need|want|would\s+like)\s+(?:some\s+)?(?:help|advice|assistance)(?:\s+(?:with|on|about|for))?\b/iu,
  /^i\s+have\s+(?:a|an|some)\s+(?:question|problem|issue|concern)(?:\s+(?:with|about|on|regarding))?\b/iu,
  /^(?:i\s+have\s+a\s+)?(?:question|problem|issue|concern)\s+(?:with|about|on|regarding)\b/iu,
  // What's left once a removed name or number is cut out of the middle:
  // "My name is Juan and my phone ..." / "call me 0917... my screen ...".
  /^(?:and|but|then|also|at|tapos|pero|y)\b/iu,
  /^(?:call|text|message|contact|email|reach)\s+me(?:\s+(?:at|on|po))?\b/iu,
];
const PUNCTUATION_LEAD = /^[\s,.;:!?\-–—…'"()]+/u;
// "[phone number removed]" and similar markers left by redactPersonalInfo.
const REDACTION = /\[[^\]]*removed\]/giu;

function stripOpeners(text) {
  let rest = text;
  for (let i = 0; i < 12; i += 1) {
    const before = rest;
    rest = rest.replace(PUNCTUATION_LEAD, "");
    for (const opener of OPENERS) rest = rest.replace(opener, "");
    rest = rest.replace(PUNCTUATION_LEAD, "");
    if (rest === before) break;
  }
  return rest;
}

// Cuts at a word boundary and adds "…" when the text is too long.
function shorten(text) {
  if (text.length <= MAX_LENGTH) return text;
  const cut = text.slice(0, MAX_LENGTH - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > 20 ? cut.slice(0, lastSpace) : cut).replace(/[\s,.;:–—-]+$/u, "")}…`;
}

/**
 * A title from the user's message, or null when the message says nothing
 * about the problem yet ("hi", "hello po", "?").
 */
export function titleFromMessage(message) {
  const clean = redactPersonalInfo(String(message ?? ""))
    .replace(REDACTION, " ")
    .replace(/[\u0000-\u001f\u007f]+/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();

  // The first sentence that still says something once the openers are gone.
  const sentences = clean.split(/(?<=[.!?])\s+|\s*\n\s*/u);
  for (const sentence of sentences) {
    const body = stripOpeners(sentence)
      .replace(/[\s.!?,;:…]+$/u, "")
      .trim();
    // At least two letters, so "?" or "ok 2" never becomes a title.
    if ((body.match(/\p{L}/gu) ?? []).length < 2) continue;
    return shorten(body.charAt(0).toLocaleUpperCase() + body.slice(1));
  }
  return null;
}

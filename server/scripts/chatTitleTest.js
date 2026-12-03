// server/scripts/chatTitleTest.js
// Checks utils/ai/chatTitle.js: AI assistant chats are named from what the
// user asked, without greetings, filler or personal details, and never by a
// number shared across accounts. Calls nothing external.
//
//   npm --prefix server run ai:title-test
import { isAutoTitle, titleFromMessage } from "../utils/ai/chatTitle.js";

// [message, expected title]
const CASES = [
  ["My phone will not charge. What should I check first?", "My phone will not charge"],
  ["hi", null],
  ["Hello po!", null],
  ["good morning po, sira ang screen ng cellphone ko", "Sira ang screen ng cellphone ko"],
  ["Hi! Good evening. My laptop screen flickers when I move it", "My laptop screen flickers when I move it"],
  ["Can you help me with my tablet that got wet?", "My tablet that got wet"],
  ["I need help with my iPhone 13 battery draining fast", "My iPhone 13 battery draining fast"],
  ["patulong po, ayaw mag on ng laptop ko", "Ayaw mag on ng laptop ko"],
  ["Buenas tardes, el mio telefono no ta prende", "El mio telefono no ta prende"],
  ["Maayong buntag, guba akong cellphone", "Guba akong cellphone"],
  ["Missing keys on my keyboard", "Missing keys on my keyboard"],
  ["Power button stuck on Samsung A54", "Power button stuck on Samsung A54"],
  ["sorry, my phone fell in water", "Sorry, my phone fell in water"],
  ["My name is Juan Dela Cruz and my phone is broken", "My phone is broken"],
  ["call me 0917 123 4567 my screen is cracked", "My screen is cracked"],
  ["?", null],
  ["", null],
  [
    "My Lenovo ThinkPad T14 Gen 3 keeps restarting every few minutes when I open Chrome",
    "My Lenovo ThinkPad T14 Gen 3 keeps restarting…",
  ],
];

const AUTO = [
  ["Chat #41", true],
  ["chat #7", true],
  ["New chat", true],
  ["New Chat", true],
  ["", true],
  [null, true],
  ["Chat about my phone", false],
  ["My laptop", false],
];

let failed = 0;
for (const [message, expected] of CASES) {
  const got = titleFromMessage(message);
  const ok = got === expected;
  if (!ok) failed += 1;
  console.log(`${ok ? "ok  " : "FAIL"} ${JSON.stringify(message)} -> ${JSON.stringify(got)}${ok ? "" : ` (expected ${JSON.stringify(expected)})`}`);
  if (got && got.length > 50) {
    failed += 1;
    console.log(`FAIL title longer than 50 characters: ${got.length}`);
  }
}
for (const [title, expected] of AUTO) {
  const got = isAutoTitle(title);
  if (got !== expected) {
    failed += 1;
    console.log(`FAIL isAutoTitle(${JSON.stringify(title)}) = ${got}, expected ${expected}`);
  }
}

console.log(failed ? `\n${failed} failed` : "\nAll passed");
process.exit(failed ? 1 : 0);

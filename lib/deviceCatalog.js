// lib/deviceCatalog.js
// What the device form knows about devices, so people can fill it in from
// the device itself instead of searching the web (QA 2026-12-10):
//   * the brands offered for each device type (plus "Other" to type one),
//   * which operating systems a brand's devices run (an Apple phone can only
//     be iOS; a Samsung phone only Android), so the OS follows the brand,
//   * model suggestions for the common brands (suggestions only: any model
//     can still be typed),
//   * where to find each detail on the device ("Settings > About phone").
//
// Keep BRANDS, ALIASES, the OS rules and the text patterns in sync with
// server/utils/deviceCatalog.js: the server refuses an OS that doesn't match
// the brand, and text that isn't device information.

export const OTHER_BRAND = "Other";

export const BRANDS = {
  PHONE: ["Apple", "Samsung", "Xiaomi", "OPPO", "vivo", "realme", "Infinix", "TECNO", "Huawei", "Honor", "Google", "OnePlus", "Nokia", "Motorola", "itel"],
  TABLET: ["Apple", "Samsung", "Xiaomi", "Huawei", "Lenovo", "Microsoft", "Honor", "realme", "OPPO"],
  LAPTOP: ["Apple", "Acer", "ASUS", "Lenovo", "HP", "Dell", "MSI", "Huawei", "Microsoft", "Samsung"],
  DESKTOP: ["Apple", "Dell", "HP", "Lenovo", "Acer", "ASUS", "MSI"],
};

// Names people type for a brand's product line ("iPhone", "Redmi").
const ALIASES = {
  iphone: "Apple",
  ipad: "Apple",
  macbook: "Apple",
  mac: "Apple",
  imac: "Apple",
  redmi: "Xiaomi",
  poco: "Xiaomi",
  mi: "Xiaomi",
  pixel: "Google",
  "google pixel": "Google",
  surface: "Microsoft",
};

/** The listed spelling of a brand for this device type ("samsung" -> "Samsung"), or null. */
export function canonicalBrand(type, brand) {
  const key = String(brand ?? "").trim().toLowerCase();
  if (!key) return null;
  const listed = (BRANDS[type] ?? []).find((name) => name.toLowerCase() === key);
  if (listed) return listed;
  const alias = ALIASES[key];
  return alias && (BRANDS[type] ?? []).includes(alias) ? alias : null;
}

// Operating systems by device type and brand. `default` is every other
// listed brand; `other` is a brand typed under "Other" (or a custom-built
// desktop with no brand).
const OS_RULES = {
  PHONE: {
    Apple: ["iOS"],
    Huawei: ["HarmonyOS", "Android"],
    default: ["Android"],
    other: ["Android", "HarmonyOS", "Other"],
  },
  TABLET: {
    Apple: ["iPadOS"],
    Huawei: ["HarmonyOS", "Android"],
    Microsoft: ["Windows"],
    default: ["Android"],
    other: ["Android", "Windows", "HarmonyOS", "Other"],
  },
  LAPTOP: {
    Apple: ["macOS"],
    Microsoft: ["Windows"],
    MSI: ["Windows", "Linux"],
    Huawei: ["Windows", "Linux"],
    default: ["Windows", "Linux", "ChromeOS"],
    other: ["Windows", "Linux", "ChromeOS", "Other"],
  },
  DESKTOP: {
    Apple: ["macOS"],
    default: ["Windows", "Linux"],
    other: ["Windows", "Linux", "Other"],
  },
};

/** The operating systems this brand's devices of this type can run. */
export function osOptions(type, brand) {
  const rules = OS_RULES[type];
  if (!rules) return [];
  const listed = canonicalBrand(type, brand);
  if (!listed) return rules.other;
  return rules[listed] ?? rules.default;
}

// What a brand, model or specification may contain: letters (accents
// included), numbers, spaces and the punctuation model names use
// ("Galaxy A54 5G", "iPhone 13 Pro Max", "Core i5-1135G7", "1 TB HDD + 256 GB SSD").
export const DEVICE_TEXT_RE = /^[A-Za-z0-9À-ÖØ-öø-ÿ][A-Za-z0-9À-ÖØ-öø-ÿ .,'"()+\-/&#]*$/;
export const DEVICE_TEXT_MESSAGE = "Use letters, numbers and - + ( ) / . only.";
// Serial, IMEI and model numbers: letters, numbers, dashes, slashes, dots.
export const ID_TEXT_RE = /^[A-Za-z0-9][A-Za-z0-9 \-/.]*$/;
export const ID_TEXT_MESSAGE = "Use letters, numbers, dashes and slashes only.";

// Model suggestions for the common brands: recent and popular models in the
// Philippines. Only hints: a model that isn't listed can still be typed.
const MODELS = {
  PHONE: {
    Apple: [
      "iPhone 17 Pro Max", "iPhone 17 Pro", "iPhone Air", "iPhone 17",
      "iPhone 16 Pro Max", "iPhone 16 Pro", "iPhone 16 Plus", "iPhone 16", "iPhone 16e",
      "iPhone 15 Pro Max", "iPhone 15 Pro", "iPhone 15 Plus", "iPhone 15",
      "iPhone 14 Pro Max", "iPhone 14 Pro", "iPhone 14 Plus", "iPhone 14",
      "iPhone 13 Pro Max", "iPhone 13 Pro", "iPhone 13", "iPhone 13 mini",
      "iPhone 12 Pro Max", "iPhone 12 Pro", "iPhone 12", "iPhone 12 mini",
      "iPhone 11 Pro Max", "iPhone 11 Pro", "iPhone 11",
      "iPhone SE (3rd generation)", "iPhone SE (2nd generation)",
      "iPhone XS Max", "iPhone XS", "iPhone XR", "iPhone X",
      "iPhone 8 Plus", "iPhone 8", "iPhone 7 Plus", "iPhone 7",
    ],
    Samsung: [
      "Galaxy S25 Ultra", "Galaxy S25+", "Galaxy S25",
      "Galaxy S24 Ultra", "Galaxy S24+", "Galaxy S24", "Galaxy S24 FE",
      "Galaxy S23 Ultra", "Galaxy S23+", "Galaxy S23", "Galaxy S23 FE",
      "Galaxy S22 Ultra", "Galaxy S22", "Galaxy S21 Ultra", "Galaxy S21", "Galaxy S21 FE",
      "Galaxy Z Fold6", "Galaxy Z Flip6", "Galaxy Z Fold5", "Galaxy Z Flip5",
      "Galaxy A56 5G", "Galaxy A55 5G", "Galaxy A54 5G", "Galaxy A36 5G", "Galaxy A35 5G", "Galaxy A34 5G",
      "Galaxy A26 5G", "Galaxy A25 5G", "Galaxy A16", "Galaxy A15", "Galaxy A14",
      "Galaxy A06", "Galaxy A05s", "Galaxy A05", "Galaxy A04s",
      "Galaxy Note20 Ultra", "Galaxy Note10+",
    ],
    Xiaomi: [
      "Xiaomi 14T Pro", "Xiaomi 14T", "Xiaomi 14", "Xiaomi 13T Pro", "Xiaomi 13T",
      "Redmi Note 14 Pro+ 5G", "Redmi Note 14 Pro 5G", "Redmi Note 14",
      "Redmi Note 13 Pro+ 5G", "Redmi Note 13 Pro", "Redmi Note 13", "Redmi Note 12",
      "Redmi 14C", "Redmi 13C", "Redmi 13", "Redmi 12", "Redmi A3",
      "POCO X7 Pro", "POCO X6 Pro", "POCO X6", "POCO F6", "POCO M6 Pro", "POCO C65",
    ],
    OPPO: [
      "Find X8", "Reno13 5G", "Reno12 5G", "Reno12 F", "Reno11 5G", "Reno11 F", "Reno10 5G", "Reno8 T",
      "A79 5G", "A78", "A60", "A58", "A38", "A18", "A17",
    ],
    vivo: ["X200 Pro", "X100 Pro", "V40", "V30", "V29", "Y100", "Y28", "Y27", "Y18", "Y17s", "Y03"],
    realme: [
      "realme 13 Pro+ 5G", "realme 13 Pro 5G", "realme 12 Pro+ 5G", "realme 12 Pro 5G", "realme 12",
      "realme 11 Pro+", "realme GT 6", "realme Note 50",
      "realme C75", "realme C67", "realme C65", "realme C55", "realme C53", "realme C51",
    ],
    Infinix: [
      "Zero 40 5G", "Zero 30 5G", "GT 20 Pro", "Note 40 Pro", "Note 40", "Note 30",
      "Hot 50 Pro+", "Hot 50", "Hot 40 Pro", "Hot 40i", "Hot 30", "Smart 9", "Smart 8",
    ],
    TECNO: [
      "Camon 30", "Camon 20 Pro", "Pova 6 Pro 5G", "Pova 5",
      "Spark 30", "Spark 20 Pro+", "Spark 20 Pro", "Spark 20", "Spark 10 Pro", "POP 8",
    ],
    Huawei: ["Pura 70 Ultra", "Pura 70 Pro", "Pura 70", "P60 Pro", "P50 Pro", "Mate 50 Pro", "nova 13", "nova 12 SE", "nova 11i", "nova Y90", "nova Y72"],
    Honor: ["Magic6 Pro", "Honor 200 Pro", "Honor 200", "Honor 90", "X9c", "X9b", "X8b", "X7b"],
    Google: ["Pixel 9 Pro XL", "Pixel 9 Pro", "Pixel 9", "Pixel 8 Pro", "Pixel 8", "Pixel 8a", "Pixel 7 Pro", "Pixel 7", "Pixel 7a", "Pixel 6a"],
    OnePlus: ["OnePlus 13", "OnePlus 12", "OnePlus 12R", "OnePlus 11", "Nord 4", "Nord CE4"],
    Nokia: ["G42 5G", "G21", "C32", "C22"],
    Motorola: ["edge 50 Pro", "moto g84 5G", "moto g54"],
    itel: ["A70", "P55", "S23"],
  },
  TABLET: {
    Apple: [
      "iPad Pro 13-inch (M4)", "iPad Pro 11-inch (M4)", "iPad Air 13-inch (M2)", "iPad Air 11-inch (M2)",
      "iPad (10th generation)", "iPad (9th generation)", "iPad mini (A17 Pro)", "iPad mini (6th generation)",
    ],
    Samsung: ["Galaxy Tab S10 Ultra", "Galaxy Tab S10+", "Galaxy Tab S9", "Galaxy Tab S9 FE", "Galaxy Tab A9+", "Galaxy Tab A9", "Galaxy Tab A8", "Galaxy Tab S6 Lite"],
    Xiaomi: ["Xiaomi Pad 6", "Redmi Pad Pro", "Redmi Pad SE"],
    Huawei: ["MatePad Pro 13.2", "MatePad 11.5", "MatePad SE"],
    Lenovo: ["Tab P12", "Tab P11 (2nd Gen)", "Tab M11", "Tab M10 Plus (3rd Gen)"],
    Microsoft: ["Surface Pro 9", "Surface Go 4", "Surface Go 3"],
    Honor: ["Pad 9", "Pad X9"],
    realme: ["realme Pad 2"],
    OPPO: ["Pad Air"],
  },
  LAPTOP: {
    Apple: [
      "MacBook Air 15-inch (M3)", "MacBook Air 13-inch (M3)", "MacBook Air (M2)", "MacBook Air (M1)",
      "MacBook Pro 14-inch (M4)", "MacBook Pro 14-inch (M3)", "MacBook Pro 16-inch", "MacBook Pro 13-inch (M2)",
    ],
    Acer: ["Aspire 3", "Aspire 5", "Aspire 7", "Swift Go 14", "Swift 3", "Nitro V 15", "Nitro 5", "Predator Helios Neo 16"],
    ASUS: ["Vivobook Go 14", "Vivobook 15", "Vivobook S 14", "Zenbook 14 OLED", "TUF Gaming A15", "TUF Gaming F15", "ROG Strix G16", "ROG Zephyrus G14"],
    Lenovo: ["IdeaPad Slim 3", "IdeaPad Slim 5", "IdeaPad Gaming 3", "LOQ 15", "Legion 5", "ThinkPad E14", "ThinkPad T14", "ThinkBook 14", "Yoga Slim 7"],
    HP: ["HP 14s", "HP 15", "Pavilion 15", "Pavilion x360 14", "Victus 15", "OMEN 16", "ProBook 450", "EliteBook 840"],
    Dell: ["Inspiron 14", "Inspiron 15", "Vostro 14", "Latitude 5420", "XPS 13", "G15"],
    MSI: ["Modern 14", "Modern 15", "Thin GF63", "Katana 15", "Cyborg 15"],
    Huawei: ["MateBook D14", "MateBook D15", "MateBook 14"],
    Microsoft: ["Surface Laptop 5", "Surface Laptop Go 3"],
    Samsung: ["Galaxy Book4", "Galaxy Book3"],
  },
  DESKTOP: {
    Apple: ["iMac 24-inch (M3)", "iMac 24-inch (M1)", "Mac mini (M4)", "Mac mini (M2)", "Mac Studio"],
    Dell: ["OptiPlex 7090", "OptiPlex 3000", "Inspiron Desktop", "Vostro Desktop"],
    HP: ["ProDesk 400", "EliteDesk 800", "Pavilion Desktop", "Victus 15L", "OMEN 25L"],
    Lenovo: ["ThinkCentre M70s", "ThinkCentre M720q", "IdeaCentre 3", "Legion Tower 5"],
    Acer: ["Aspire TC", "Veriton", "Nitro 50"],
    ASUS: ["ExpertCenter D5", "ROG Strix G10"],
    MSI: ["MAG Infinite", "Codex"],
  },
};

/** Up to `limit` model suggestions for this brand that match what's typed so far. */
export function modelSuggestions(type, brand, typed = "", limit = 6) {
  const listed = canonicalBrand(type, brand);
  const models = (listed && MODELS[type]?.[listed]) || [];
  const needle = String(typed).trim().toLowerCase();
  if (models.some((model) => model.toLowerCase() === needle)) return [];
  const words = needle.split(/\s+/).filter(Boolean);
  return models.filter((model) => words.every((word) => model.toLowerCase().includes(word))).slice(0, limit);
}

/** A model placeholder that matches the brand ("e.g. iPhone 13"), or null. */
export function modelExample(type, brand) {
  const listed = canonicalBrand(type, brand);
  const models = (listed && MODELS[type]?.[listed]) || [];
  return models.length ? `e.g. ${models[Math.min(models.length - 1, Math.floor(models.length / 2))]}` : null;
}

/** True when `model` is one of this brand's suggested models. */
export function isSuggestedModel(type, brand, model) {
  const listed = canonicalBrand(type, brand);
  const needle = String(model ?? "").trim().toLowerCase();
  return Boolean(needle) && ((listed && MODELS[type]?.[listed]) || []).some((m) => m.toLowerCase() === needle);
}

// ---- Where to find each detail on the device ---------------------------------

// The "family" decides where things are: iPhone/iPad settings, Android
// settings, a Mac's About This Mac, or Windows settings.
function family(type, brand) {
  const apple = canonicalBrand(type, brand) === "Apple";
  if (type === "PHONE" || type === "TABLET") return apple ? "ios" : "android";
  return apple ? "mac" : "windows";
}

const ABOUT_ANDROID = (type) => `Settings > About ${type === "TABLET" ? "tablet" : "phone"}`;

const TIPS = {
  model: {
    ios: "Settings > General > About > Model Name",
    android: (type) => `${ABOUT_ANDROID(type)} (the model name)`,
    mac: "Apple menu > About This Mac",
    windows: "Settings > System > About, or the sticker under the device",
  },
  model_number: {
    ios: "Settings > General > About > Model Number (tap it to see the A number, e.g. A2643)",
    android: (type) => `${ABOUT_ANDROID(type)} > Model number (Samsung: e.g. SM-A546E)`,
    mac: "On the bottom of the Mac, or Apple menu > About This Mac > More Info",
    windows: "On the sticker under the device or on the box",
  },
  serial_number: {
    ios: (type) => (type === "PHONE" ? "Dial *#06# for the IMEI, or Settings > General > About" : "Settings > General > About > Serial Number"),
    android: (type) => (type === "PHONE" ? "Dial *#06# for the IMEI" : `${ABOUT_ANDROID(type)} > Status (serial number)`),
    mac: "Apple menu > About This Mac (Serial number)",
    windows: "On the sticker under the device, or on the box",
  },
  storage: {
    ios: "Settings > General > About > Capacity",
    android: (type) => `${ABOUT_ANDROID(type)}, or Settings > Storage`,
    mac: "Apple menu > About This Mac > More Info > Storage",
    windows: "Settings > System > Storage",
  },
  ram: {
    android: (type) => `${ABOUT_ANDROID(type)} (RAM or Memory)`,
    mac: "Apple menu > About This Mac (Memory)",
    windows: "Settings > System > About (Installed RAM)",
  },
  processor: {
    mac: "Apple menu > About This Mac (Chip or Processor)",
    windows: "Settings > System > About (Processor)",
  },
  gpu: {
    mac: "Apple menu > About This Mac (Graphics)",
    windows: "Task Manager > Performance > GPU",
  },
  motherboard: {
    windows: "Press Windows + R, type msinfo32, then look for BaseBoard Product",
  },
  psu: {
    windows: "Printed on the label of the power supply inside the case",
  },
  screen_size: {
    ios: "Measured corner to corner; on the box",
    android: "Measured corner to corner; on the box",
    mac: "Shown in the model name, e.g. 13-inch",
    windows: "Measured corner to corner; on the box or the sticker",
  },
};

/** Where to find this detail on the device, or null when there's no tip. */
export function fieldTip(type, brand, key) {
  const tip = TIPS[key]?.[family(type, brand)];
  if (!tip) return null;
  return typeof tip === "function" ? tip(type) : tip;
}

/** Fields a brand's devices don't show anywhere (iPhones and iPads never show their RAM). */
export function hiddenFields(type, brand) {
  const listed = canonicalBrand(type, brand);
  if (listed === "Apple" && (type === "PHONE" || type === "TABLET")) return ["ram"];
  if (listed === "Apple" && type === "DESKTOP") return ["motherboard", "psu"];
  return [];
}

/** Model number placeholder that matches the brand (empty when there's no common format). */
export function modelNumberExample(type, brand) {
  const listed = canonicalBrand(type, brand);
  if (listed === "Apple") return type === "LAPTOP" || type === "DESKTOP" ? "e.g. A2681" : "e.g. A2643";
  if (listed === "Samsung") return type === "TABLET" ? "e.g. SM-X200" : "e.g. SM-A546E";
  return "";
}

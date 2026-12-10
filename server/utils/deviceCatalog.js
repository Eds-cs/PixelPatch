// utils/deviceCatalog.js
// Brands per device type, the operating systems each brand's devices run, and
// what device text may contain (QA 2026-12-10). Mirror of lib/deviceCatalog.js
// (which also holds the model suggestions and "where to find it" tips); keep
// BRANDS, ALIASES, OS_RULES and the patterns in sync.

export const BRANDS = {
  PHONE: ["Apple", "Samsung", "Xiaomi", "OPPO", "vivo", "realme", "Infinix", "TECNO", "Huawei", "Honor", "Google", "OnePlus", "Nokia", "Motorola", "itel"],
  TABLET: ["Apple", "Samsung", "Xiaomi", "Huawei", "Lenovo", "Microsoft", "Honor", "realme", "OPPO"],
  LAPTOP: ["Apple", "Acer", "ASUS", "Lenovo", "HP", "Dell", "MSI", "Huawei", "Microsoft", "Samsung"],
  DESKTOP: ["Apple", "Dell", "HP", "Lenovo", "Acer", "ASUS", "MSI"],
};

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

/** The listed spelling of a brand for this device type, or null. */
export function canonicalBrand(type, brand) {
  const key = String(brand ?? "").trim().toLowerCase();
  if (!key) return null;
  const listed = (BRANDS[type] ?? []).find((name) => name.toLowerCase() === key);
  if (listed) return listed;
  const alias = ALIASES[key];
  return alias && (BRANDS[type] ?? []).includes(alias) ? alias : null;
}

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

export const DEVICE_TEXT_RE = /^[A-Za-z0-9À-ÖØ-öø-ÿ][A-Za-z0-9À-ÖØ-öø-ÿ .,'"()+\-/&#]*$/;
export const ID_TEXT_RE = /^[A-Za-z0-9][A-Za-z0-9 \-/.]*$/;

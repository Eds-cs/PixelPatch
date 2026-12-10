// utils/deviceSpecs.js
// Device types PixelPatch repairs and the specifications required for each.
// Keep in sync with lib/deviceSpecs.js (the app's form).
//
// Since 2026-12-03 only what identifies the device is required (brand and
// model; a desktop only its model, as custom builds have no brand). The rest
// is optional: clients found the long form overwhelming, and most specs can
// be looked up from the model.
//
// Since 2026-12-10 (QA): no colour; brand, model and specifications may only
// hold device text (letters, numbers, - + ( ) / .), a listed brand is saved
// with its listed spelling, and the operating system has to match the brand
// (an Apple phone is iOS). Rules: utils/deviceCatalog.js.
//
// brand, model, serial_number and model_number have their own devices
// columns; every other specification is stored in devices.specs (JSON).

import { LIMITS, tooLongMessage } from "./inputLimits.js";
import { DEVICE_TEXT_RE, ID_TEXT_RE, canonicalBrand, osOptions } from "./deviceCatalog.js";

const COLUMNS = ["brand", "model", "serial_number", "model_number"];

export const DEVICE_TYPES = {
  PHONE: {
    label: "Phone",
    required: ["brand", "model"],
    specs: ["storage", "ram", "os"],
  },
  // Added 2026-12-09 (server/sql/2026-12-09_device_type_tablet.sql): shops
  // list Tablet services, so clients can add a tablet.
  TABLET: {
    label: "Tablet",
    required: ["brand", "model"],
    specs: ["storage", "ram", "os", "screen_size"],
  },
  LAPTOP: {
    label: "Laptop",
    required: ["brand", "model"],
    specs: ["processor", "ram", "storage", "gpu", "screen_size", "os"],
  },
  DESKTOP: {
    label: "Desktop (CPU)",
    required: ["model"],
    specs: ["processor", "motherboard", "ram", "storage", "gpu", "psu", "os"],
  },
};

const LABELS = {
  brand: "Brand",
  model: "Model",
  storage: "Storage",
  ram: "RAM",
  processor: "Processor",
  os: "Operating system",
  gpu: "Graphics card",
  screen_size: "Screen size",
  motherboard: "Motherboard",
  psu: "Power supply",
};

// Every device detail (columns and specifications) shares one limit,
// LIMITS.deviceField in utils/inputLimits.js (the app uses it as maxLength).
const MAX_SPEC = LIMITS.deviceField;
const MAX_COLUMN = LIMITS.deviceField;
const COLUMN_LABELS = { brand: "Brand", model: "Model", serial_number: "Serial number", model_number: "Model number" };

/**
 * Checks a device form for its type. Returns { error } or
 * { device_type, columns: { brand, model, serial_number, model_number }, specs }.
 * `specs` arrives as a JSON string (multipart form) or an object.
 */
export function validateDevice(body) {
  const deviceType = String(body?.device_type ?? "").toUpperCase();
  const type = DEVICE_TYPES[deviceType];
  if (!type) return { error: "Choose the device type: phone, tablet, laptop or desktop (CPU)." };

  let rawSpecs = body?.specs ?? {};
  if (typeof rawSpecs === "string") {
    try {
      rawSpecs = rawSpecs ? JSON.parse(rawSpecs) : {};
    } catch {
      return { error: "Invalid device specifications." };
    }
  }
  if (!rawSpecs || typeof rawSpecs !== "object" || Array.isArray(rawSpecs)) {
    return { error: "Invalid device specifications." };
  }

  const text = (value) => String(value ?? "").trim();
  const columns = Object.fromEntries(COLUMNS.map((key) => [key, text(body?.[key])]));
  const longColumn = COLUMNS.find((key) => columns[key].length > MAX_COLUMN);
  if (longColumn) return { error: tooLongMessage(COLUMN_LABELS[longColumn], MAX_COLUMN) };
  for (const key of ["brand", "model"]) {
    if (columns[key] && !DEVICE_TEXT_RE.test(columns[key])) {
      return { error: `${COLUMN_LABELS[key]}: use letters, numbers and - + ( ) / . only.` };
    }
  }
  for (const key of ["serial_number", "model_number"]) {
    if (columns[key] && !ID_TEXT_RE.test(columns[key])) {
      return { error: `${COLUMN_LABELS[key]}: use letters, numbers, dashes and slashes only.` };
    }
  }
  // A listed brand keeps its listed spelling ("samsung" -> "Samsung").
  columns.brand = canonicalBrand(deviceType, columns.brand) ?? columns.brand;

  // Only the specifications this type asks for are kept.
  const specs = {};
  for (const key of type.specs) {
    if (rawSpecs[key] !== null && typeof rawSpecs[key] === "object") return { error: "Invalid device specifications." };
    const value = text(rawSpecs[key]);
    if (value.length > MAX_SPEC) return { error: tooLongMessage(LABELS[key] ?? "A specification", MAX_SPEC) };
    if (value && !DEVICE_TEXT_RE.test(value)) {
      return { error: `${LABELS[key] ?? "A specification"}: use letters, numbers and - + ( ) / . only.` };
    }
    if (value) specs[key] = value;
  }

  // The operating system has to match the brand (an Apple phone runs iOS).
  if (specs.os && !osOptions(deviceType, columns.brand).includes(specs.os)) {
    return { error: `Choose an operating system that ${columns.brand || "this device"} uses: ${osOptions(deviceType, columns.brand).join(", ")}.` };
  }

  for (const key of type.required) {
    const value = COLUMNS.includes(key) ? columns[key] : specs[key];
    if (!value) return { error: `${LABELS[key] ?? key} is required for a ${type.label.toLowerCase()}.` };
  }

  return { device_type: deviceType, columns, specs };
}

/** A name for the device when the owner didn't give one. */
export function defaultDeviceName(deviceType, columns) {
  return [columns.brand, columns.model].filter(Boolean).join(" ") || DEVICE_TYPES[deviceType]?.label || "Device";
}

// server/utils/quotationLines.js
// The priced lines a shop types into a quotation, on top of the request's
// services (whose prices come from shop_services): parts and one
// "Labour / custom work" charge. Checked here for create and update
// (controllers/repairController.js). Added 2026-12-03.
//
// Total = services + parts + labour (labor_fee). A ₱0 total is only allowed
// for a warranty repair (covered work is free, business rule 9): a ₱0
// quotation is paid in full the moment the client approves it, so for any
// other job the shop would have no way left to charge.

import db from "../config/db.js";
import { LIMITS } from "./inputLimits.js";

// Whole pesos (request_quotation_parts.cost and labor_fee are decimal(10,0)).
const MAX_PESOS = 1_000_000;
const MAX_PARTS = 20;
export const DEFAULT_LABOR_NOTE = "Labour";

function wholePesos(value) {
  if (value === null || value === undefined || value === "") return 0;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 && n <= MAX_PESOS ? n : null;
}

/**
 * Body: { isPartsNeeded, parts: [{ name, cost }], labor: { amount, note } }.
 * Returns { error, field } or { parts, partsTotal, laborFee, laborNote }.
 */
export function checkQuotationLines({ isPartsNeeded, parts, labor } = {}) {
  const list = isPartsNeeded ? (Array.isArray(parts) ? parts : null) : [];
  if (list === null) return { error: "Invalid parts list.", field: "parts" };
  if (list.length > MAX_PARTS) return { error: `Up to ${MAX_PARTS} parts per quotation.`, field: "parts" };

  const cleanParts = [];
  for (const part of list) {
    const name = String(part?.name ?? "").trim();
    const cost = wholePesos(part?.cost);
    if (!name) return { error: "Give each part a name.", field: "parts" };
    if (name.length > LIMITS.partName) return { error: `Part names can be up to ${LIMITS.partName} characters.`, field: "parts" };
    if (cost === null) return { error: "Part prices must be whole pesos from ₱0 to ₱1,000,000.", field: "parts" };
    cleanParts.push({ name, cost });
  }

  const laborFee = wholePesos(labor?.amount);
  if (laborFee === null) {
    return { error: "Labour must be whole pesos from ₱0 to ₱1,000,000.", field: "labor" };
  }
  const note = String(labor?.note ?? "").trim();
  if (note.length > LIMITS.laborNote) {
    return { error: `Describe the labour in up to ${LIMITS.laborNote} characters.`, field: "labor" };
  }

  return {
    parts: cleanParts,
    partsTotal: cleanParts.reduce((sum, part) => sum + part.cost, 0),
    laborFee,
    laborNote: laborFee > 0 ? note || DEFAULT_LABOR_NOTE : null,
  };
}

/** Whether this request is the repair created by an accepted warranty claim. */
export async function isWarrantyRepair(requestId) {
  const [[row]] = await db.promise().query(
    "SELECT 1 AS yes FROM warranty_claims WHERE linked_request_id = ? LIMIT 1",
    [requestId]
  );
  return Boolean(row);
}

export const ZERO_TOTAL_MESSAGE =
  "This quotation comes to ₱0. Add a service, a part or a labour charge. Only warranty repairs can be free.";

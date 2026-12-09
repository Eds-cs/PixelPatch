// server/controllers/repairController.js
import db from "../config/db.js";
import { isValidDateOnly } from "../utils/dateValidation.js";
import { onlineAmountProblem, quotationTerms } from "../utils/paymentTerms.js";
import { startRepairFor, completeRepairFor } from "../utils/repairLifecycle.js";
import { checkQuotationLines, isWarrantyRepair, ZERO_TOTAL_MESSAGE } from "../utils/quotationLines.js";
import { loadPaymentState, confirmCashBalanceFor, requestPaymentFor, cancelUnpaidRepair } from "../utils/paymentPlan.js";
import { validateWarranty } from "../utils/warranty.js";
import { claimsForRequest } from "../utils/warrantyClaims.js";
import { notifyRepair } from "../utils/notifications.js";
import { postRepairConfirmation, postRepairUpdate } from "../utils/repairCards.js";

// service_requests.client_approved: NULL = undecided, 1 = approved, 0 = cancelled.
const CANCELLED_MESSAGE = "The client cancelled this repair request";

/* ----------------------------------------------------------
   Helper: Promise wrapper for db.query()
----------------------------------------------------------- */
function query(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.query(sql, params, (err, results) => {
      if (err) reject(err);
      else resolve(results);
    });
  });
}

/* ----------------------------------------------------------
   Resolve shop_id for logged-in business
----------------------------------------------------------- */
async function resolveShopIdForUser(req) {
  if (req.shopId) return req.shopId;

  const userId = req.user?.id;
  if (!userId) {
    console.log("❌ No user found on request.");
    return null;
  }

  console.log("🔄 Fetching shop for user:", userId);

  // ❗ FIX: Use query() wrapper, NOT db.query destructuring
  const rows = await query(
    `SELECT id FROM shops WHERE user_id = ? LIMIT 1`,
    [userId]
  );

  if (rows.length === 0) {
    console.log("⚠️ No shop found for this user.");
    return null;
  }

  console.log("✅ Shop resolved:", rows[0].id);
  return rows[0].id;
}

export { resolveShopIdForUser };

/* ============================================================
   1. GET ALL REPAIRS FOR SHOP
============================================================ */
export const getRepairsForShop = async (req, res) => {
  try {
    console.log("\n=======================");
    console.log("📥 GET /repairs - Fetch Repairs for Shop");
    console.log("=======================\n");

    const shopId = await resolveShopIdForUser(req);
    console.log("🏪 Resolved shopId:", shopId);

    if (!shopId) {
      return res.status(404).json({
        success: false,
        message: "Shop not found for user",
      });
    }

    console.log("📡 Getting repairs for shop:", shopId);

    const sql = `
      SELECT 
        sr.id,
        u.first_name AS client,
        d.name AS deviceType,
        sr.issue_description,
        sr.decision AS decisionStatus,
        sr.status,
        sr.payment_status,
        sr.deposit_paid_at,
        sr.client_approved,
        DATE_FORMAT(sr.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
        (SELECT COUNT(*) FROM warranty_claims wc WHERE wc.request_id = sr.id AND wc.status = 'OPEN') AS open_warranty_claims,
        EXISTS (SELECT 1 FROM warranty_claims wl WHERE wl.linked_request_id = sr.id) AS is_warranty_repair,

        /* Fallback for old MySQL: return comma-separated service list */
        COALESCE(GROUP_CONCAT(ss.name SEPARATOR ', '), '') AS services

      FROM service_requests sr
      JOIN users u ON sr.client_id = u.id
      JOIN devices d ON sr.device_id = d.id

      LEFT JOIN service_request_items sri ON sri.request_id = sr.id
      LEFT JOIN shop_services ss ON ss.id = sri.service_id

      WHERE sr.shop_id = ?
      GROUP BY sr.id, u.first_name, d.name, sr.issue_description,
        sr.decision, sr.status, sr.payment_status, sr.deposit_paid_at, sr.client_approved, sr.created_at
      ORDER BY sr.id DESC
    `;

    const repairs = await query(sql, [shopId]);

    console.log("📤 Repairs returned:", repairs.length);


    return res.json({
      success: true,
      repairs,
    });

  } catch (error) {
    console.log("❌ Error fetching repairs:", error);
    return res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

/* ============================================================
   2. GET REPAIR BY ID
============================================================ */
// Like a delivery app: the shop sees the client's phone only while it has to
// reach them, so it can call about a pickup or an on-site visit. That is from
// when the shop accepts a PICKUP or ONSITE repair until 3 days after it is
// completed (bringing the device back). Never for drop-off, a rejected or
// cancelled request, or after that. Clients never see a shop's phone; they
// use chat (controllers/shopController.js).
const CLIENT_PHONE_DAYS_AFTER_COMPLETION = 3;
export function clientPhoneFor(row) {
  if (!row.client_phone) return null;
  if (row.delivery_method !== "PICKUP" && row.delivery_method !== "ONSITE") return null;
  if (row.decisionStatus !== "ACCEPTED") return null;
  // client_approved: NULL = undecided, 0 = cancelled (check null before Number).
  if (row.client_approved !== null && row.client_approved !== undefined && Number(row.client_approved) === 0) return null;
  if (row.status === "COMPLETED") {
    const completed = row.completed_at ? new Date(row.completed_at).getTime() : NaN;
    if (!Number.isFinite(completed)) return null;
    if (Date.now() - completed > CLIENT_PHONE_DAYS_AFTER_COMPLETION * 24 * 60 * 60 * 1000) return null;
  }
  return row.client_phone;
}

export const getRepairById = async (req, res) => {
  try {
    const { id } = req.params;

    console.log("\n=======================");
    console.log("📥 GET /repairs/" + id);
    console.log("=======================\n");

    const shopId = await resolveShopIdForUser(req);
    if (!shopId) {
      return res.status(404).json({
        success: false,
        message: "Shop not found",
      });
    }

    const rows = await query(
      `
        SELECT 
          sr.id,
          sr.issue_description,
          sr.decision AS decisionStatus,
          sr.status,
          sr.rejection_reason, 
          sr.delivery_method,
          sr.preferred_date,
          sr.is_received,
          sr.received_at,
          sr.received_method,
          sr.payment_status,
          sr.deposit_paid_at,
          sr.client_approved,
          sr.client_approved_at,

          CONCAT(u.first_name, ' ', u.last_name) AS client,
          u.phone AS client_phone,
          sr.completed_at,
          d.name AS deviceType,
          d.device_type,
          d.brand AS device_brand,
          d.model AS device_model,
          d.serial_number AS device_serial_number,
          d.model_number AS device_model_number,
          d.specs AS device_specs,

          CONCAT_WS(', ',
            a.street,
            a.barangay,
            a.city,
            a.province,
            a.postal_code
          ) AS pickupAddress,

          CONCAT_WS(', ',
            shop_address.street,
            shop_address.barangay,
            shop_address.city,
            shop_address.province,
            shop_address.postal_code
          ) AS shopAddress,

          COALESCE(GROUP_CONCAT(DISTINCT ss.name SEPARATOR ', '), '') AS services

        FROM service_requests sr
        LEFT JOIN users u ON sr.client_id = u.id
        LEFT JOIN devices d ON sr.device_id = d.id
        LEFT JOIN addresses a ON sr.pickup_address_id = a.id
        LEFT JOIN shops s ON sr.shop_id = s.id
        LEFT JOIN addresses shop_address ON s.address_id = shop_address.id
        LEFT JOIN service_request_items sri ON sri.request_id = sr.id
        LEFT JOIN shop_services ss ON ss.id = sri.service_id

        WHERE sr.id = ? AND sr.shop_id = ?
        GROUP BY sr.id
        LIMIT 1;
      `,
      [id, shopId]
    );


    if (rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Repair not found or unauthorized",
      });
    }

    const row = rows[0];
    // Deposit and balance (utils/paymentPlan.js).
    const { plan: paymentPlan } = await loadPaymentState(row.id);
    // Warranty claims on this repair, and the original repair when this is a
    // warranty repair (business rule 9).
    const warrantyClaims = await claimsForRequest(row.id);
    const [warrantyOf] = await query(
      "SELECT id AS claim_id, request_id FROM warranty_claims WHERE linked_request_id = ? LIMIT 1",
      [row.id]
    );

    const repair = {
      id: row.id,
      status: row.status, 
      client: row.client,
      deviceType: row.deviceType,
      // The client's device with its type-specific specifications
      // (lib/deviceSpecs.js specRows reads this shape).
      device: {
        device_type: row.device_type,
        brand: row.device_brand,
        model: row.device_model,
        serial_number: row.device_serial_number,
        model_number: row.device_model_number,
        specs: row.device_specs,
      },
      issueDescription: row.issue_description,
      decisionStatus: row.decisionStatus,
      rejectionReason: row.rejection_reason,
      deliveryMethod: row.delivery_method,
      preferredDate: row.preferred_date,
      isReceived: Boolean(row.is_received),
      receivedAt: row.received_at,
      receivedMethod: row.received_method,
      pickupAddress: row.pickupAddress || null,
      shopAddress: row.shopAddress || null,
      services: row.services ? row.services.split(", ") : [],
      paymentStatus: row.payment_status,
      depositPaidAt: row.deposit_paid_at,
      clientApprovedAt: row.client_approved_at,
      // The open link for what is due now (deposit or balance), if any.
      paymentLink: paymentPlan?.due?.payment_link ?? null,
      paymentPlan,
      warrantyClaims,
      warrantyOf: warrantyOf ?? null,
      // NULL = undecided, 1 = approved, 0 = cancelled by the client.
      clientApproved: row.client_approved,
      // Only while the shop has to reach the client (see clientPhoneFor).
      clientPhone: clientPhoneFor(row),
    };

    return res.json({
      success: true,
      repair,
    });

  } catch (error) {
    console.error("Error fetching repair:", error);
    return res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

export const getRepairServices = async (req, res) => {
  try {
    const rows = await query(
      `SELECT ss.id, ss.name, ss.category, ss.base_price,
              EXISTS (
                SELECT 1 FROM service_request_items selected_item
                WHERE selected_item.request_id = sr.id AND selected_item.service_id = ss.id
              ) AS selected
       FROM service_requests sr
       JOIN shop_services ss ON ss.shop_id = sr.shop_id
       WHERE sr.id = ? AND sr.shop_id = ?
         -- Unreviewed services can't be added; ones already on the request still show.
         AND (ss.review_status = 'APPROVED' OR EXISTS (
           SELECT 1 FROM service_request_items si WHERE si.request_id = sr.id AND si.service_id = ss.id
         ))
       ORDER BY ss.name ASC`,
      [req.params.id, req.shopId]
    );

    return res.json({ services: rows });
  } catch (error) {
    console.error("Error fetching repair services:", error);
    return res.status(500).json({ message: "Unable to fetch repair services" });
  }
};

export const addRepairServices = async (req, res) => {
  const rawServiceIds = req.body?.serviceIds;
  if (!Array.isArray(rawServiceIds) || rawServiceIds.length === 0) {
    return res.status(400).json({ message: "Choose at least one service" });
  }

  const serviceIds = [...new Set(rawServiceIds.map(Number))];
  if (serviceIds.some((serviceId) => !Number.isSafeInteger(serviceId) || serviceId <= 0)) {
    return res.status(400).json({ message: "Invalid service selection" });
  }

  try {
    const [requestRows, availableRows, existingRows] = await Promise.all([
      query(
        `SELECT sr.decision, sr.status, sr.payment_status, sr.client_approved, rq.id AS quotation_id
         FROM service_requests sr
         LEFT JOIN request_quotations rq ON rq.request_id = sr.id
         WHERE sr.id = ? AND sr.shop_id = ?
         LIMIT 1`,
        [req.params.id, req.shopId]
      ),
      query(
        `SELECT id FROM shop_services WHERE shop_id = ? AND review_status = 'APPROVED' AND id IN (${serviceIds.map(() => "?").join(",")})`,
        [req.shopId, ...serviceIds]
      ),
      query(
        `SELECT service_id FROM service_request_items WHERE request_id = ?`,
        [req.params.id]
      ),
    ]);

    if (requestRows.length === 0) {
      return res.status(404).json({ message: "Repair not found" });
    }

    const repair = requestRows[0];
    if (repair.client_approved === 0) {
      return res.status(409).json({ message: CANCELLED_MESSAGE });
    }
    if (
      repair.decision !== "ACCEPTED" ||
      repair.status === "IN_PROGRESS" ||
      repair.status === "COMPLETED" ||
      repair.payment_status !== "PENDING" ||
      repair.quotation_id
    ) {
      return res.status(409).json({ message: "Services can only be added before quotation and payment" });
    }

    if (availableRows.length !== serviceIds.length) {
      return res.status(400).json({ message: "One or more services are not offered by this shop or are awaiting admin approval" });
    }

    const existingIds = new Set(existingRows.map((row) => Number(row.service_id)));
    const newIds = serviceIds.filter((serviceId) => !existingIds.has(serviceId));
    for (const serviceId of newIds) {
      await query(
        `INSERT INTO service_request_items (request_id, service_id) VALUES (?, ?)`,
        [req.params.id, serviceId]
      );
    }

    return res.json({ success: true, added: newIds.length });
  } catch (error) {
    console.error("Error adding repair services:", error);
    return res.status(500).json({ message: "Unable to add services to this repair" });
  }
};


/* ============================================================
   3. REJECT REPAIR
============================================================ */
export const rejectRepair = async (req, res) => {
  try {
    const { id } = req.params;
    const { reason } = req.body;

    console.log("\n=======================");
    console.log("📥 POST /repairs/reject/" + id);
    console.log("Reason:", reason);
    console.log("=======================\n");

    const shopId = await resolveShopIdForUser(req);
    if (!shopId) {
      return res.status(404).json({ success: false, message: "Shop not found" });
    }

    // Check ownership
    const existing = await query(
      `SELECT id, client_approved FROM service_requests WHERE id = ? AND shop_id = ? LIMIT 1`,
      [id, shopId]
    );

    if (existing.length === 0) {
      console.log("🚫 Reject attempt denied — not your request");
      return res.status(403).json({
        success: false,
        message: "Not authorized",
      });
    }

    if (existing[0].client_approved === 0) {
      return res.status(409).json({ success: false, message: CANCELLED_MESSAGE });
    }

    // Update status
    await query(
      `UPDATE service_requests 
       SET decision = 'REJECTED',
           rejection_reason = ?,
           updated_at = NOW()
       WHERE id = ?`,
      [reason, id]
    );

    console.log("✅ Repair rejected");

    notifyRepair(Number(id), "REQUEST_REJECTED");
    return res.json({ success: true, message: "Repair request rejected." });

  } catch (error) {
    console.log("❌ Error rejecting repair:", error);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

/* ============================================================
   4. CONFIRM (ACCEPT) REPAIR
============================================================ */
export const confirmRepair = async (req, res) => {
  try {
    const { id } = req.params;

    console.log("\n=======================");
    console.log("📥 POST /repairs/confirm/" + id);
    console.log("=======================\n");

    const shopId = await resolveShopIdForUser(req);
    if (!shopId) {
      return res.status(404).json({
        success: false,
        message: "Shop not found"
      });
    }

    // Check ownership
    const existing = await query(
      `SELECT id, decision, client_approved FROM service_requests
       WHERE id = ? AND shop_id = ? LIMIT 1`,
      [id, shopId]
    );

    if (existing.length === 0) {
      console.log("🚫 Confirm attempt denied — not your request");
      return res.status(403).json({
        success: false,
        message: "Not authorized"
      });
    }

    if (existing[0].client_approved === 0) {
      return res.status(409).json({ success: false, message: CANCELLED_MESSAGE });
    }

    // Prevent double decision
    if (existing[0].decision !== "PENDING") {
      return res.status(400).json({
        success: false,
        message: "Request already decided"
      });
    }

    // Update decision
    await query(
      `UPDATE service_requests
       SET decision = 'ACCEPTED',
           status = 'REVIEW',
           rejection_reason = NULL,
           updated_at = NOW()
       WHERE id = ?`,
      [id]
    );

    console.log("✅ Repair confirmed");
    // "Repair confirmed" card in the repair's chat (utils/repairCards.js).
    await postRepairConfirmation(Number(id), req.user.id);

    return res.json({
      success: true,
      message: "Repair request confirmed."
    });

  } catch (error) {
    console.log("❌ Error confirming repair:", error);
    return res.status(500).json({
      success: false,
      message: "Server error"
    });
  }
};

/* ============================================================
   4. SAVE ASSESSMENT
============================================================ */
export const saveAssessment = async (req, res) => {
  try {
    const { id } = req.params;
    const {
      deviceCondition,
      observedIssues,
      recommendation,
      isRemote
    } = req.body;

    const shopId = await resolveShopIdForUser(req);
    if (!shopId) {
      return res.status(404).json({
        success: false,
        message: "Shop not found"
      });
    }

    // 1️⃣ Verify ownership + ACCEPTED
    const requestRows = await query(
      `SELECT id, decision, client_approved
       FROM service_requests
       WHERE id = ? AND shop_id = ?
       LIMIT 1`,
      [id, shopId]
    );

    if (requestRows.length === 0) {
      return res.status(403).json({
        success: false,
        message: "Not authorized"
      });
    }

    if (requestRows[0].client_approved === 0) {
      return res.status(409).json({ success: false, message: CANCELLED_MESSAGE });
    }

    if (requestRows[0].decision !== "ACCEPTED") {
      return res.status(400).json({
        success: false,
        message: "Assessment allowed only for accepted repairs"
      });
    }
    // ❌ Lock assessment if quotation already exists
    const quotationRows = await query(
      `SELECT id FROM request_quotations WHERE request_id = ? LIMIT 1`,
      [id]
    );

    if (quotationRows.length > 0) {
      return res.status(403).json({
        success: false,
        message: "Assessment is locked because a quotation already exists"
      });
    }

    // 2️⃣ Check if assessment exists
    const existing = await query(
      `SELECT id FROM request_assessments WHERE request_id = ? LIMIT 1`,
      [id]
    );

    if (existing.length > 0) {
      // 🔁 UPDATE
      await query(
        `UPDATE request_assessments
         SET device_condition = ?,
             observed_issues = ?,
             recommendation = ?,
             is_remote = ?,
             updated_at = NOW()
         WHERE request_id = ?`,
        [
          deviceCondition || null,
          observedIssues || null,
          recommendation || null,
          isRemote ? 1 : 0,
          id
        ]
      );

      return res.json({
        success: true,
        message: "Assessment updated successfully"
      });
    }

    // ➕ INSERT (first time)
    try {
      await query(
        `INSERT INTO request_assessments
         (request_id, device_condition, observed_issues, recommendation, is_remote, created_at)
         VALUES (?, ?, ?, ?, ?, NOW())`,
        [
          id,
          deviceCondition || null,
          observedIssues || null,
          recommendation || null,
          isRemote ? 1 : 0
        ]
      );
    } catch (insertError) {
      // request_assessments.request_id is UNIQUE: two simultaneous first
      // saves cannot both insert.
      if (insertError.code === "ER_DUP_ENTRY") {
        return res.status(409).json({
          success: false,
          message: "An assessment already exists for this repair. Reload and try again."
        });
      }
      throw insertError;
    }

    return res.json({
      success: true,
      message: "Assessment created successfully"
    });

  } catch (error) {
    console.error("❌ Error saving assessment:", error);
    return res.status(500).json({
      success: false,
      message: "Server error"
    });
  }
};


/* ============================================================
   5. GET ASSESSMENT BY REQUEST
============================================================ */
export const getAssessmentByRequest = async (req, res) => {
  try {
    const { id } = req.params;

    console.log("\n=======================");
    console.log("📥 GET /repairs/" + id + "/assessment");
    console.log("=======================\n");

    const shopId = await resolveShopIdForUser(req);
    if (!shopId) {
      return res.status(404).json({
        success: false,
        message: "Shop not found"
      });
    }

    // Verify ownership
    const rows = await query(
      `
      SELECT 
        ra.id,
        ra.device_condition,
        ra.observed_issues,
        ra.recommendation,
        ra.is_remote,
        ra.created_at,
        ra.updated_at
      FROM request_assessments ra
      JOIN service_requests sr ON sr.id = ra.request_id
      WHERE sr.id = ? AND sr.shop_id = ?
      LIMIT 1
      `,
      [id, shopId]
    );

    if (rows.length === 0) {
      return res.json({
        success: true,
        assessment: null
      });
    }

    const row = rows[0];

    return res.json({
      success: true,
      assessment: {
        id: row.id,
        deviceCondition: row.device_condition,
        observedIssues: row.observed_issues,
        recommendation: row.recommendation,
        isRemote: !!row.is_remote,
        createdAt: row.created_at,
        updatedAt: row.updated_at
      }
    });

  } catch (error) {
    console.error("❌ Error fetching assessment:", error);
    return res.status(500).json({
      success: false,
      message: "Server error"
    });
  }
};


export const createQuotation = async (req, res) => {
  try {
    const { id } = req.params; // service_requests.id
    const {
      estimatedCompletionTime,
      isPartsNeeded,
      parts = [],
      labor,
      warranty,
      depositPercent,
      allowCash
    } = req.body;

    if (!isValidDateOnly(estimatedCompletionTime)) {
      return res.status(400).json({ message: "A valid estimated completion date is required" });
    }

    // Parts and "Labour / custom work" (utils/quotationLines.js).
    const lines = checkQuotationLines({ isPartsNeeded, parts, labor });
    if (lines.error) {
      return res.status(400).json({ success: false, message: lines.error, field: lines.field });
    }

    const shopId = await resolveShopIdForUser(req);
    if (!shopId) {
      return res.status(404).json({
        success: false,
        message: "Shop not found"
      });
    }

    // Payment terms for this job: the shop's defaults unless the form changed
    // them. The quotation keeps its own copy (utils/paymentTerms.js).
    const [shopRow] = await query(
      "SELECT accepts_cash, default_deposit_percent FROM shops WHERE id = ? LIMIT 1",
      [shopId]
    );
    const payment = quotationTerms(shopRow, { depositPercent, allowCash });
    if (payment.error) {
      return res.status(400).json({ success: false, message: payment.error });
    }

    // Warranty (optional, the shop decides: utils/warranty.js).
    const checkedWarranty = validateWarranty(warranty);
    if (checkedWarranty.error) {
      return res.status(400).json({ success: false, message: checkedWarranty.error, field: checkedWarranty.field });
    }

    /* -------------------------------------------------
       1️⃣ Verify request ownership + accepted + assessment
    -------------------------------------------------- */
    const requestRows = await query(
      `SELECT sr.id, ra.id AS assessment_id
       FROM service_requests sr
       JOIN request_assessments ra ON ra.request_id = sr.id
       WHERE sr.id = ?
         AND sr.shop_id = ?
         AND sr.decision = 'ACCEPTED'
         AND sr.client_approved IS NULL
       LIMIT 1`,
      [id, shopId]
    );

    if (requestRows.length === 0) {
      return res.status(403).json({
        success: false,
        message: "Quotation requires an accepted request with assessment"
      });
    }

    const assessmentId = requestRows[0].assessment_id;

    /* -------------------------------------------------
       2️⃣ Prevent duplicate quotation
    -------------------------------------------------- */
    const existingQuote = await query(
      `SELECT id FROM request_quotations WHERE request_id = ? LIMIT 1`,
      [id]
    );

    if (existingQuote.length > 0) {
      return res.status(409).json({
        success: false,
        message: "Quotation already exists"
      });
    }

    /* -------------------------------------------------
       3️⃣ Compute SERVICE TOTAL from shop_services
    -------------------------------------------------- */
    const serviceTotalRows = await query(
      `SELECT COALESCE(SUM(ss.base_price), 0) AS service_total
       FROM service_request_items sri
       JOIN shop_services ss ON ss.id = sri.service_id
       WHERE sri.request_id = ?`,
      [id]
    );

    const serviceTotal = Number(serviceTotalRows[0].service_total || 0);

    /* -------------------------------------------------
       4️⃣ PARTS and LABOUR (checked above)
    -------------------------------------------------- */
    const { partsTotal, laborFee, laborNote } = lines;

    /* -------------------------------------------------
       5️⃣ FINAL ESTIMATED COST = services + parts + labour
    -------------------------------------------------- */
    const estimatedCost = serviceTotal + partsTotal + laborFee;

    // ₱0 only for a warranty repair (utils/quotationLines.js).
    if (estimatedCost <= 0 && !(await isWarrantyRepair(Number(id)))) {
      return res.status(400).json({ success: false, message: ZERO_TOTAL_MESSAGE, field: "labor" });
    }

    // Every online part must be payable by card (₱20 minimum).
    const tooSmall = onlineAmountProblem(estimatedCost, payment.terms.depositPercent, payment.terms.allowCash);
    if (tooSmall) {
      return res.status(400).json({ success: false, message: tooSmall, field: "depositPercent" });
    }

    /* -------------------------------------------------
       6️⃣ Insert quotation
    -------------------------------------------------- */
    let result;
    try {
      result = await query(
        `INSERT INTO request_quotations
         (request_id, assessment_id, labor_fee, labor_note, estimated_cost, deposit_percent, allow_cash,
          estimated_completion_time, is_parts_needed,
          status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', NOW(), NOW())`,
        [
          id,
          assessmentId,
          laborFee,
          laborNote,
          estimatedCost,
          payment.terms.depositPercent,
          payment.terms.allowCash ? 1 : 0,
          estimatedCompletionTime || null,
          lines.parts.length ? 1 : 0
        ]
      );
    } catch (insertError) {
      // request_quotations.request_id is UNIQUE: enforces the one-quotation
      // rule even if two requests pass the existence check above together.
      if (insertError.code === "ER_DUP_ENTRY") {
        return res.status(409).json({
          success: false,
          message: "Quotation already exists"
        });
      }
      throw insertError;
    }

    const quotationId = result.insertId;

    /* -------------------------------------------------
       7️⃣ Insert PARTS (if any)
    -------------------------------------------------- */
    for (const part of lines.parts) {
      await query(
        `INSERT INTO request_quotation_parts
         (request_quotation_id, name, cost)
         VALUES (?, ?, ?)`,
        [quotationId, part.name, part.cost]
      );
    }

    /* -------------------------------------------------
       8️⃣ Insert WARRANTY (optional)
    -------------------------------------------------- */
    if (checkedWarranty.warranty) {
      const w = checkedWarranty.warranty;
      await query(
        `INSERT INTO request_quotation_warranties
         (request_quotation_id, is_warranty_covered,
          warranty_value, warranty_unit, coverage, exclusions)
         VALUES (?, 1, ?, ?, ?, ?)`,
        [quotationId, w.value, w.unit, w.coverage, w.exclusions]
      );
    }

    // "Quotation sent" card in the repair's chat (utils/repairCards.js).
    await postRepairUpdate(Number(id), req.user.id, "QUOTE_SENT");

    return res.json({
      success: true,
      message: "Quotation created successfully",
      quotationId,
      breakdown: {
        serviceTotal,
        partsTotal,
        laborFee,
        estimatedCost
      }
    });

  } catch (error) {
    console.error("❌ Error creating quotation:", error);
    return res.status(500).json({
      success: false,
      message: "Server error"
    });
  }
};


export const getQuotationByRequest = async (req, res) => {
  try {
    const { id } = req.params;

    const quotationRows = await query(
      `SELECT rq.*,
              DATE_FORMAT(rq.estimated_completion_time, '%Y-%m-%d') AS estimated_completion_date
       FROM request_quotations rq
       JOIN service_requests sr ON sr.id = rq.request_id
       WHERE rq.request_id = ? AND sr.shop_id = ?
       LIMIT 1`,
      [id, req.shopId]
    );

    if (quotationRows.length === 0) {
      return res.json({ quotation: null });
    }

    const quotation = quotationRows[0];

    const parts = await query(
      `SELECT name, cost
       FROM request_quotation_parts
       WHERE request_quotation_id = ?`,
      [quotation.id]
    );

    const warranty = await query(
      `SELECT is_warranty_covered, warranty_value, warranty_unit, coverage, exclusions
       FROM request_quotation_warranties
       WHERE request_quotation_id = ?
       LIMIT 1`,
      [quotation.id]
    );

    const services = await query(
      `SELECT ss.name, ss.base_price
      FROM service_request_items sri
      JOIN shop_services ss ON ss.id = sri.service_id
      WHERE sri.request_id = ?`,
      [id]
    );

    return res.json({
      quotation,
      services,
      parts,
      warranty: warranty[0] || null
    });

  } catch (error) {
    console.error("❌ Error fetching quotation:", error);
    res.status(500).json({ message: "Server error" });
  }
};

export const updateQuotation = async (req, res) => {
  try {
    const { id } = req.params; // service_requests.id
    const {
      estimatedCompletionTime,
      isPartsNeeded,
      parts = [],
      labor,
      warranty,
      depositPercent,
      allowCash
    } = req.body;

    if (!isValidDateOnly(estimatedCompletionTime)) {
      return res.status(400).json({ message: "A valid estimated completion date is required" });
    }

    // Parts and "Labour / custom work" (utils/quotationLines.js).
    const lines = checkQuotationLines({ isPartsNeeded, parts, labor });
    if (lines.error) {
      return res.status(400).json({ success: false, message: lines.error, field: lines.field });
    }

    const shopId = await resolveShopIdForUser(req);
    if (!shopId) {
      return res.status(404).json({
        success: false,
        message: "Shop not found"
      });
    }

    // 1️⃣ Get quotation + verify ownership + editable status. A quotation is
    // locked once the client has approved (or cancelled): its price, parts,
    // warranty and payment terms are what the client agreed to.
    const rows = await query(
      `SELECT rq.id AS quotation_id, rq.deposit_percent, rq.allow_cash, sr.client_approved,
              s.accepts_cash, s.default_deposit_percent
       FROM request_quotations rq
       JOIN service_requests sr ON sr.id = rq.request_id
       JOIN shops s ON s.id = sr.shop_id
       WHERE rq.request_id = ?
         AND sr.shop_id = ?
         AND rq.status = 'PENDING'
       LIMIT 1`,
      [id, shopId]
    );

    if (rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Editable quotation not found"
      });
    }

    if (rows[0].client_approved !== null) {
      return res.status(409).json({
        success: false,
        message: "The client has already responded to this quotation, so it can't be changed."
      });
    }

    const quotationId = rows[0].quotation_id;

    // Payment terms: keep the quotation's own unless the form sends new ones.
    const payment = quotationTerms(rows[0], {
      depositPercent: depositPercent ?? rows[0].deposit_percent,
      allowCash: allowCash ?? (Number(rows[0].allow_cash) === 1),
    });
    if (payment.error) {
      return res.status(400).json({ success: false, message: payment.error });
    }

    const checkedWarranty = validateWarranty(warranty);
    if (checkedWarranty.error) {
      return res.status(400).json({ success: false, message: checkedWarranty.error, field: checkedWarranty.field });
    }

    // Every online part must be payable by card (₱20 minimum), checked
    // before anything is written.
    {
      const [{ service_total: plannedServices }] = await query(
        `SELECT COALESCE(SUM(ss.base_price), 0) AS service_total
           FROM service_request_items sri JOIN shop_services ss ON ss.id = sri.service_id
          WHERE sri.request_id = ?`,
        [id]
      );
      const plannedTotal = Number(plannedServices || 0) + lines.partsTotal + lines.laborFee;
      // ₱0 only for a warranty repair (utils/quotationLines.js).
      if (plannedTotal <= 0 && !(await isWarrantyRepair(Number(id)))) {
        return res.status(400).json({ success: false, message: ZERO_TOTAL_MESSAGE, field: "labor" });
      }
      const tooSmall = onlineAmountProblem(plannedTotal, payment.terms.depositPercent, payment.terms.allowCash);
      if (tooSmall) {
        return res.status(400).json({ success: false, message: tooSmall, field: "depositPercent" });
      }
    }

    // 2️⃣ Update quotation (non-price fields, and the labour line)
    await query(
      `UPDATE request_quotations
       SET estimated_completion_time = ?,
           is_parts_needed = ?,
           labor_fee = ?,
           labor_note = ?,
           deposit_percent = ?,
           allow_cash = ?,
           updated_at = NOW()
       WHERE id = ?`,
      [
        estimatedCompletionTime || null,
        lines.parts.length ? 1 : 0,
        lines.laborFee,
        lines.laborNote,
        payment.terms.depositPercent,
        payment.terms.allowCash ? 1 : 0,
        quotationId
      ]
    );

    // 3️⃣ Replace parts
    await query(
      `DELETE FROM request_quotation_parts
       WHERE request_quotation_id = ?`,
      [quotationId]
    );

    for (const part of lines.parts) {
      await query(
        `INSERT INTO request_quotation_parts
         (request_quotation_id, name, cost)
         VALUES (?, ?, ?)`,
        [quotationId, part.name, part.cost]
      );
    }

    // -------------------------------------------------
    // 4️⃣ RECOMPUTE ESTIMATED COST (THIS WAS MISSING)
    // -------------------------------------------------

    // Service total
    const serviceTotalRows = await query(
      `SELECT COALESCE(SUM(ss.base_price), 0) AS service_total
       FROM service_request_items sri
       JOIN shop_services ss ON ss.id = sri.service_id
       WHERE sri.request_id = ?`,
      [id]
    );

    const serviceTotal = Number(serviceTotalRows[0].service_total || 0);

    // Total = services + parts + labour
    const estimatedCost = serviceTotal + lines.partsTotal + lines.laborFee;

    // Update total
    await query(
      `UPDATE request_quotations
       SET estimated_cost = ?, updated_at = NOW()
       WHERE id = ?`,
      [estimatedCost, quotationId]
    );

    // 5️⃣ Replace warranty
    await query(
      `DELETE FROM request_quotation_warranties
       WHERE request_quotation_id = ?`,
      [quotationId]
    );

    if (checkedWarranty.warranty) {
      const w = checkedWarranty.warranty;
      await query(
        `INSERT INTO request_quotation_warranties
         (request_quotation_id, is_warranty_covered, warranty_value, warranty_unit, coverage, exclusions)
         VALUES (?, 1, ?, ?, ?, ?)`,
        [quotationId, w.value, w.unit, w.coverage, w.exclusions]
      );
    }

    return res.json({
      success: true,
      message: "Quotation updated successfully",
      estimatedCost
    });

  } catch (error) {
    console.error("❌ Error updating quotation:", error);
    return res.status(500).json({
      success: false,
      message: "Server error"
    });
  }
};

export const setQuotationCompletionDate = async (req, res) => {
  const completionDate = req.body?.estimatedCompletionTime;
  if (!isValidDateOnly(completionDate)) {
    return res.status(400).json({ message: "A valid estimated completion date is required" });
  }

  try {
    const shopId = await resolveShopIdForUser(req);
    if (!shopId) {
      return res.status(404).json({ success: false, message: "Shop not found" });
    }

    const result = await query(
      `UPDATE request_quotations rq
       JOIN service_requests sr ON sr.id = rq.request_id
       SET rq.estimated_completion_time = ?, rq.updated_at = NOW()
       WHERE rq.request_id = ?
         AND sr.shop_id = ?
         AND sr.decision = 'ACCEPTED'
         AND sr.payment_status = 'PENDING'
         AND rq.status = 'PENDING'`,
      [completionDate, req.params.id, shopId]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({
        success: false,
        message: "Pending quotation not found or no longer editable",
      });
    }

    return res.json({ success: true, message: "Estimated completion date saved" });
  } catch (error) {
    console.error("Error saving quotation completion date:", error);
    return res.status(500).json({ message: "Unable to save completion date" });
  }
};


// Step 8 (shared with the staff portal: utils/repairLifecycle.js).
export const startRepair = async (req, res) => {
  if (!req.user || Number(req.user.role_id) !== 3) {
    return res.status(403).json({ message: "Business access only" });
  }
  try {
    const { status, body } = await startRepairFor({ requestId: req.params.id, shopId: req.shopId, actorUserId: req.user.id });
    return res.status(status).json(body);
  } catch (err) {
    console.error("startRepair:", err.code || err.message);
    return res.status(500).json({ message: "DB error" });
  }
};

// GET repair in progress or completed (business view)
export const getRepairInProgress = (req, res) => {
  const user = req.user;
  const requestId = req.params.id;

  /* ----------------------------------
     Auth guard (business only)
  ---------------------------------- */
  if (!user || user.role_id !== 3) {
    return res.status(403).json({ message: "Business access only" });
  }

  /* ----------------------------------
     Main query
     - LEFT JOINs so history never breaks
     - IN_PROGRESS + COMPLETED supported
     - started_at derived, not stored
  ---------------------------------- */
  const sql = `
    SELECT
      sr.id,
      sr.status,
      sr.payment_status,
      sr.issue_description,
      sr.delivery_method,
      sr.preferred_date,
      sr.created_at,
      sr.updated_at,
      sr.completed_at,

      /* started_at logic:
         when repair moved out of PENDING/REVIEW */
      CASE
        WHEN sr.status IN ('IN_PROGRESS', 'COMPLETED')
        THEN sr.updated_at
        ELSE NULL
      END AS started_at,

      d.name AS device_name,

      /* ASSESSMENT */
      ra.device_condition,
      ra.observed_issues,
      ra.recommendation,
      ra.is_remote,

      /* QUOTATION */
      rq.estimated_cost,
      rq.estimated_completion_time,

      /* PAYMENT */
      p.amount AS paid_amount,
      p.paid_at,
      p.payment_link,

      /* SERVICES */
      GROUP_CONCAT(
        DISTINCT CONCAT('S::', ss.name, '||', ss.base_price)
        SEPARATOR '##'
      ) AS services,

      /* PARTS */
      GROUP_CONCAT(
        DISTINCT CONCAT('P::', rqp.name, '||', rqp.cost)
        SEPARATOR '##'
      ) AS parts

    FROM service_requests sr
    JOIN devices d
      ON d.id = sr.device_id

    LEFT JOIN request_assessments ra
      ON ra.request_id = sr.id

    LEFT JOIN request_quotations rq
      ON rq.request_id = sr.id

    /* A repair can have several payments (deposit, balance): their total. */
    LEFT JOIN (SELECT request_id, SUM(amount) AS amount, MAX(paid_at) AS paid_at, MAX(payment_link) AS payment_link
         FROM payments WHERE status = 'PAID' GROUP BY request_id) p
      ON p.request_id = sr.id

    LEFT JOIN service_request_items sri
      ON sri.request_id = sr.id

    LEFT JOIN shop_services ss
      ON ss.id = sri.service_id

    LEFT JOIN request_quotation_parts rqp
      ON rqp.request_quotation_id = rq.id

    WHERE sr.id = ? AND sr.shop_id = ?
      AND sr.status IN ('IN_PROGRESS', 'COMPLETED')

    GROUP BY sr.id
    LIMIT 1
  `;

  db.query(sql, [requestId, req.shopId], (err, rows) => {
    if (err) {
      console.error("❌ getRepairInProgress error:", err);
      return res.status(500).json({ message: "DB error" });
    }

    if (rows.length === 0) {
      return res.status(404).json({
        message: "Repair not found or not accessible"
      });
    }

    const row = rows[0];

    /* ----------------------------------
       Parse SERVICES safely
    ---------------------------------- */
    const services = row.services
      ? row.services.split("##").map(item => {
          const [, payload] = item.split("S::");
          if (!payload) return null;
          const [name, price] = payload.split("||");
          return {
            name,
            price: Number(price) || 0
          };
        }).filter(Boolean)
      : [];

    /* ----------------------------------
       Parse PARTS safely
    ---------------------------------- */
    const parts = row.parts
      ? row.parts.split("##").map(item => {
          const [, payload] = item.split("P::");
          if (!payload) return null;
          const [name, cost] = payload.split("||");
          return {
            name,
            cost: Number(cost) || 0
          };
        }).filter(Boolean)
      : [];

    /* ----------------------------------
       Final response (NULL-SAFE)
    ---------------------------------- */
    return res.json({
      repair: {
        id: row.id,
        status: row.status,
        payment_status: row.payment_status,

        created_at: row.created_at,
        started_at: row.started_at,
        completed_at: row.completed_at,
        updated_at: row.updated_at,

        device_name: row.device_name,
        issue_description: row.issue_description,
        delivery_method: row.delivery_method,
        preferred_date: row.preferred_date,

        assessment: row.device_condition || row.observed_issues || row.recommendation
          ? {
              device_condition: row.device_condition,
              observed_issues: row.observed_issues,
              recommendation: row.recommendation,
              is_remote: !!row.is_remote
            }
          : null,

        quotation: row.estimated_cost !== null
          ? {
              estimated_cost: Number(row.estimated_cost) || 0,
              estimated_completion_time: row.estimated_completion_time
            }
          : null,

        payment: row.paid_amount !== null
          ? {
              amount: Number(row.paid_amount) || 0,
              paid_at: row.paid_at,
              payment_link: row.payment_link
            }
          : null,

        services,
        parts
      }
    });
  });
};



// POST mark repair as COMPLETED
// Step 9 (shared with the staff portal: utils/repairLifecycle.js).
export const markRepairCompleted = async (req, res) => {
  if (!req.user || Number(req.user.role_id) !== 3) {
    return res.status(403).json({ message: "Business access only" });
  }
  try {
    const { status, body } = await completeRepairFor({ requestId: req.params.id, shopId: req.shopId, actorUserId: req.user.id });
    return res.status(status).json(body);
  } catch (err) {
    console.error("markRepairCompleted:", err.code || err.message);
    return res.status(500).json({ message: "Update failed" });
  }
};

// POST /api/business/repairs/:id/balance/cash
// Business rule 5: the owner confirms the client paid the balance in cash.
// Shared with the staff portal (utils/paymentPlan.js).
export const confirmCashBalance = async (req, res) => {
  if (!req.user || Number(req.user.role_id) !== 3) {
    return res.status(403).json({ message: "Business access only" });
  }
  const requestId = Number(req.params.id);
  if (!Number.isSafeInteger(requestId) || requestId <= 0) return res.status(404).json({ message: "Repair not found" });
  try {
    const { status, body } = await confirmCashBalanceFor({ requestId, shopId: req.shopId, userId: req.user.id });
    return res.status(status).json(body);
  } catch (err) {
    console.error("confirmCashBalance:", err.code || err.message);
    return res.status(500).json({ message: "Couldn't record the cash payment" });
  }
};

// POST /api/business/repairs/:id/payments/request
// "Ask the client to pay": a Payment due card in the repair's chat.
export const requestClientPayment = async (req, res) => {
  const requestId = Number(req.params.id);
  if (!Number.isSafeInteger(requestId) || requestId <= 0) return res.status(404).json({ message: "Repair not found" });
  try {
    const { status, body } = await requestPaymentFor({ requestId, shopId: req.shopId, userId: req.user.id });
    return res.status(status).json(body);
  } catch (err) {
    console.error("requestClientPayment:", err.code || err.message);
    return res.status(500).json({ message: "Couldn't ask the client to pay" });
  }
};

// POST /api/business/repairs/:id/withdraw { reason }
// The deposit is still unpaid 3 days after approval: the shop may withdraw
// (decision = REJECTED), so the repair doesn't stay open forever.
export const withdrawUnpaidRepair = async (req, res) => {
  const requestId = Number(req.params.id);
  if (!Number.isSafeInteger(requestId) || requestId <= 0) return res.status(404).json({ message: "Repair not found" });
  const reason = String(req.body?.reason ?? "").trim();
  if (reason.length < 10) return res.status(400).json({ field: "reason", message: "Tell the client why (at least 10 characters)." });
  try {
    const { status, body } = await cancelUnpaidRepair({ requestId, by: "SHOP", shopId: req.shopId, userId: req.user.id, reason });
    return res.status(status).json(body);
  } catch (err) {
    console.error("withdrawUnpaidRepair:", err.code || err.message);
    return res.status(500).json({ message: "Couldn't withdraw the repair" });
  }
};

// GET completed repair (invoice-style, read-only)
export const getCompletedRepair = (req, res) => {
  const user = req.user;
  const requestId = req.params.id;

  // Business only
  if (!user || user.role_id !== 3) {
    return res.status(403).json({ message: "Business access only" });
  }

  if (!requestId) {
    return res.status(400).json({ message: "Request ID required" });
  }

  /* ------------------------------------------------------
     1. Load completed service request
  ------------------------------------------------------ */
  const requestSql = `
    SELECT
      sr.id,
      sr.issue_description,
      sr.delivery_method,
      sr.status,
      sr.updated_at AS completed_at,

      d.name AS device_name,

      rq.estimated_completion_time,

      p.amount AS payment_amount,
      p.payment_link,
      p.paid_at

    FROM service_requests sr
    JOIN devices d ON d.id = sr.device_id
    JOIN request_quotations rq ON rq.request_id = sr.id
    -- Deposit and balance are separate rows: their total. LEFT JOIN, so a
    -- free (₱0) or unpaid-online repair still shows.
    LEFT JOIN (SELECT request_id, SUM(amount) AS amount, MAX(paid_at) AS paid_at, MAX(payment_link) AS payment_link
         FROM payments WHERE status = 'PAID' GROUP BY request_id) p ON p.request_id = sr.id

    WHERE sr.id = ? AND sr.shop_id = ?
      AND sr.status = 'COMPLETED'
    LIMIT 1
  `;

  db.query(requestSql, [requestId, req.shopId], (err, rows) => {
    if (err) {
      console.error("❌ Completed repair lookup error:", err);
      return res.status(500).json({ message: "DB error" });
    }

    if (rows.length === 0) {
      return res.status(404).json({
        message: "Completed repair not found"
      });
    }

    const repair = rows[0];

    /* ------------------------------------------------------
       1.5 Load assessment (THIS WAS MISSING)
    ------------------------------------------------------ */
    const assessmentSql = `
      SELECT
        device_condition,
        observed_issues,
        recommendation
      FROM request_assessments
      WHERE request_id = ?
      LIMIT 1
    `;

    db.query(assessmentSql, [requestId], (errA, assessmentRows) => {
      if (errA) {
        console.error("❌ Assessment lookup error:", errA);
        return res.status(500).json({ message: "DB error" });
      }

      const assessment =
        assessmentRows.length > 0 ? assessmentRows[0] : null;

      /* ------------------------------------------------------
         2. Load services
      ------------------------------------------------------ */
      const servicesSql = `
        SELECT
          ss.name,
          ss.base_price
        FROM service_request_items sri
        JOIN shop_services ss ON ss.id = sri.service_id
        WHERE sri.request_id = ?
      `;

      db.query(servicesSql, [requestId], (err2, services) => {
        if (err2) {
          console.error("❌ Services lookup error:", err2);
          return res.status(500).json({ message: "DB error" });
        }

        /* ------------------------------------------------------
           3. Load parts
        ------------------------------------------------------ */
        const partsSql = `
          SELECT
            name,
            cost
          FROM request_quotation_parts
          WHERE request_quotation_id = (
            SELECT id FROM request_quotations WHERE request_id = ?
          )
        `;

        db.query(partsSql, [requestId], (err3, parts) => {
          if (err3) {
            console.error("❌ Parts lookup error:", err3);
            return res.status(500).json({ message: "DB error" });
          }

          /* ------------------------------------------------------
             4. Respond (ASSESSMENT INCLUDED)
          ------------------------------------------------------ */
          return res.json({
            repair: {
              id: repair.id,
              device_name: repair.device_name,
              delivery_method: repair.delivery_method,
              issue_description: repair.issue_description,
              completed_at: repair.completed_at,

              assessment, // ✅ NOW INCLUDED

              quotation: {
                estimated_completion_time: repair.estimated_completion_time
              },

              services,
              parts,

              payment: {
                amount: repair.payment_amount,
                payment_link: repair.payment_link,
                paid_at: repair.paid_at
              }
            }
          });
        });
      });
    });
  });
};


/* ============================================================
   MARK DEVICE RECEIVED
   POST /api/business/repairs/:id/received
   Records that the shop has the device in hand. Pickup: the shop collected
   it (received_method = 'PICKUP'). Drop-off: the client delivered it
   (received_method = 'DELIVERY'). On-site repairs never bring the device to
   the shop, so they have nothing to receive. This does not gate any later
   workflow step.
============================================================ */
const RECEIVED_METHOD = { PICKUP: "PICKUP", DROPOFF: "DELIVERY" };

export const markDeviceReceived = async (req, res) => {
  try {
    const rows = await query(
      `SELECT delivery_method, decision, status, client_approved, is_received
       FROM service_requests
       WHERE id = ? AND shop_id = ?
       LIMIT 1`,
      [req.params.id, req.shopId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ message: "Repair not found" });
    }

    const repair = rows[0];
    const method = RECEIVED_METHOD[repair.delivery_method];

    if (repair.client_approved === 0) {
      return res.status(409).json({ message: CANCELLED_MESSAGE });
    }
    if (!method) {
      return res.status(409).json({ message: "On-site repairs don't bring the device to the shop." });
    }
    if (repair.decision !== "ACCEPTED" || repair.status === "COMPLETED") {
      return res.status(409).json({ message: "A device can be marked received after the request is accepted and before it is completed." });
    }
    if (Number(repair.is_received) === 1) {
      return res.status(409).json({ message: "This device is already marked as received." });
    }

    const result = await query(
      `UPDATE service_requests
       SET is_received = 1, received_at = NOW(), received_method = ?, updated_at = NOW()
       WHERE id = ? AND shop_id = ? AND is_received = 0`,
      [method, req.params.id, req.shopId]
    );

    if (result.affectedRows === 0) {
      return res.status(409).json({ message: "This device is already marked as received." });
    }

    return res.json({ success: true, receivedMethod: method });
  } catch (error) {
    console.error("markDeviceReceived:", { code: error.code });
    return res.status(500).json({ message: "Couldn't mark the device as received." });
  }
};

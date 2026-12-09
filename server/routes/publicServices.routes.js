import express from "express";
import db from "../config/db.js";

const router = express.Router();

/* ===============================
   TOP SHOPS
   ?bookable=1 (the home page's "Top-rated shops", since 2026-12-09): only
   shops a client can actually send a request to, by the same rules as
   routes/serviceRequests.js: the owner isn't suspended, at least one
   approved service, and at least one delivery method (an explicit
   shop_service_types row wins, else any approved service's accepts_*,
   like utils/shopDeliveryTypes.js).
================================ */
const BOOKABLE_SQL = `
      AND owner.suspended_at IS NULL
      AND EXISTS (SELECT 1 FROM shop_services ss
                   WHERE ss.shop_id = s.id AND ss.review_status = 'APPROVED')
      AND (
        EXISTS (SELECT 1 FROM shop_service_types t
                 WHERE t.shop_id = s.id AND (t.is_pickup = 1 OR t.is_dropoff = 1 OR t.Is_onsite = 1))
        OR (
          NOT EXISTS (SELECT 1 FROM shop_service_types t WHERE t.shop_id = s.id)
          AND EXISTS (SELECT 1 FROM shop_services ss
                       WHERE ss.shop_id = s.id AND ss.review_status = 'APPROVED'
                         AND (ss.accepts_pickup = 1 OR ss.accepts_dropoff = 1 OR ss.accepts_onsite = 1))
        )
      )`;

router.get("/shops", (req, res) => {
  const bookable = req.query.bookable === "1";
  const sql = `
    SELECT
      s.id,
      s.name,
      s.rating_average,
      s.is_verified,
      s.open_time,
      s.closing_time,
      s.days_from,
      s.days_to,
      s.open_days,
      a.street,
      a.barangay,
      a.province
    FROM shops s
    JOIN addresses a ON a.id = s.address_id
    JOIN users owner ON owner.id = s.user_id
    WHERE s.is_verified = 1${bookable ? BOOKABLE_SQL : ""}
    ORDER BY s.rating_average DESC
    LIMIT 10
  `;

  db.query(sql, (err, rows) => {
    if (err) {
      console.error("❌ TOP SHOPS:", err);
      return res.status(500).json({ message: "Failed to load shops" });
    }

    res.json({ shops: rows });
  });
});

/* ===============================
   POPULAR SERVICES
   ?all=1: every approved service (the Services page), not the top 10.
   Each service lists its `offers` (since 2026-12-04): the shops offering it,
   with barangay, price and hours, so the page can filter by barangay,
   "open now" and price, and name the shops on each card.
================================ */
router.get("/services", async (req, res) => {
  const all = req.query.all === "1";
  try {
    const [rows] = await db.promise().query(`
      SELECT
        CONCAT(ss.name, '-', ss.category) AS service_key,
        ss.name,
        ss.category,
        COUNT(DISTINCT ss.shop_id) AS shop_count,
        ROUND(AVG(s.rating_average), 2) AS avg_shop_rating,
        MIN(ss.base_price) AS min_price,
        MAX(ss.base_price) AS max_price
      FROM shop_services ss
      JOIN shops s ON s.id = ss.shop_id
      WHERE s.is_verified = 1
        AND ss.review_status = 'APPROVED'
      GROUP BY ss.name, ss.category
      ORDER BY avg_shop_rating DESC, shop_count DESC
      ${all ? "" : "LIMIT 10"}
    `);
    const [offers] = await db.promise().query(`
      SELECT CONCAT(ss.name, '-', ss.category) AS service_key,
             s.id AS shop_id, s.name AS shop_name, s.rating_average,
             a.barangay, ss.base_price AS price,
             s.open_time, s.closing_time, s.days_from, s.days_to, s.open_days
        FROM shop_services ss
        JOIN shops s ON s.id = ss.shop_id
        JOIN addresses a ON a.id = s.address_id
       WHERE s.is_verified = 1
         AND ss.review_status = 'APPROVED'
       ORDER BY s.rating_average DESC, s.name
    `);
    const byKey = new Map();
    for (const offer of offers) {
      const { service_key: key, ...rest } = offer;
      if (!byKey.has(key)) byKey.set(key, []);
      byKey.get(key).push({ ...rest, price: rest.price === null ? null : Number(rest.price) });
    }
    res.json({ services: rows.map((row) => ({ ...row, offers: byKey.get(row.service_key) ?? [] })) });
  } catch (err) {
    console.error("POPULAR SERVICES:", err.code || err.message);
    res.status(500).json({ message: "Failed to load services" });
  }
});


/* ===============================
   SERVICE DETAILS (PUBLIC)
   GET /api/public/services/:serviceKey
================================ */
router.get("/services/:serviceKey", (req, res) => {
  const [name, category] = req.params.serviceKey.split("-");

  if (!name || !category) {
    return res.status(400).json({ message: "Invalid service key" });
  }

  /* =========================
     SERVICE INFO
  ========================= */
  const serviceSql = `
    SELECT
      ss.name,
      ss.category,
      MIN(ss.base_price) AS min_price,
      MAX(ss.base_price) AS max_price,
      MIN(ss.estimated_timeframe) AS min_estimated_time,
      MAX(ss.estimated_timeframe) AS max_estimated_time
    FROM shop_services ss
    JOIN shops s ON s.id = ss.shop_id
    WHERE ss.name = ?
      AND ss.category = ?
      AND s.is_verified = 1
      AND ss.review_status = 'APPROVED'
    GROUP BY ss.name, ss.category
    LIMIT 1
  `;

  db.query(serviceSql, [name, category], (err, serviceRows) => {
    if (err || serviceRows.length === 0) {
      return res.status(404).json({ message: "Service not found" });
    }

    /* =========================
       SHOPS OFFERING SERVICE
    ========================= */
    const shopsSql = `
      SELECT
        s.id AS shop_id,
        s.name AS shop_name,
        s.rating_average,
        s.is_verified,
        a.street,
        a.barangay,
        a.province,
        ss.base_price,
        ss.estimated_timeframe
      FROM shop_services ss
      JOIN shops s ON s.id = ss.shop_id
      JOIN addresses a ON a.id = s.address_id
      WHERE ss.name = ?
        AND ss.category = ?
        AND s.is_verified = 1
        AND ss.review_status = 'APPROVED'
      ORDER BY s.rating_average DESC
    `;

    db.query(shopsSql, [name, category], (err2, shopRows) => {
      if (err2) {
        return res.status(500).json({ message: "Failed to load shops" });
      }

      res.json({
        service: serviceRows[0],
        shops: shopRows
      });
    });
  });
});


export default router;

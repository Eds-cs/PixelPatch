import db from "../config/db.js";

// --------------------------------------------------
// Promise wrapper
// --------------------------------------------------
const query = (sql, params = []) =>
  new Promise((resolve, reject) => {
    db.query(sql, params, (err, results) => {
      if (err) reject(err);
      else resolve(results);
    });
  });

// --------------------------------------------------
// GET BUSINESS DASHBOARD
// --------------------------------------------------
export const getBusinessDashboard = async (req, res) => {
  try {
    const userId = req.user.id;
    const range = req.query.range || "month";

    // --------------------------------------------------
    // 1. Resolve shop
    // --------------------------------------------------
    const [shop] = await query(
      "SELECT id FROM shops WHERE user_id = ? LIMIT 1",
      [userId]
    );

    if (!shop) {
      return res.status(404).json({ message: "Shop not found" });
    }

    const shopId = shop.id;

    // The range switch reloads only the charts (?only=charts&range=...).
    if (req.query.only === "charts") {
      return res.json({ range, charts: await chartsFor(shopId, range) });
    }

    // --------------------------------------------------
    // 2. Revenue range config
    // --------------------------------------------------
    let revenueCondition = "";
    let groupBy = "";

    switch (range) {
      case "week":
        revenueCondition =
          "YEARWEEK(paid_at, 1) = YEARWEEK(CURDATE(), 1)";
        groupBy = "DAY(paid_at)";
        break;

      case "year":
        revenueCondition =
          "YEAR(paid_at) = YEAR(CURDATE())";
        groupBy = "MONTH(paid_at)";
        break;

      case "month":
      default:
        revenueCondition = `
          MONTH(paid_at) = MONTH(CURDATE())
          AND YEAR(paid_at) = YEAR(CURDATE())
        `;
        groupBy = "DAY(paid_at)";
        break;
    }

    // --------------------------------------------------
    // 3. Execute queries
    // --------------------------------------------------
    const [
      clients,
      requests,
      statusCounts,
      transactions,
      revenueByPeriod,
      avgRange
    ] = await Promise.all([
      // Clients this month
      query(
        `
        SELECT COUNT(DISTINCT client_id) AS count
        FROM service_requests
        WHERE shop_id = ?
          AND MONTH(created_at) = MONTH(CURDATE())
          AND YEAR(created_at) = YEAR(CURDATE())
        `,
        [shopId]
      ),

      // Requests this month
      query(
        `
        SELECT COUNT(*) AS count
        FROM service_requests
        WHERE shop_id = ?
          AND MONTH(created_at) = MONTH(CURDATE())
          AND YEAR(created_at) = YEAR(CURDATE())
        `,
        [shopId]
      ),

      // Status breakdown
      query(
        `
        SELECT
          SUM(decision = 'PENDING') AS pending,
          SUM(decision = 'ACCEPTED') AS accepted,
          SUM(status = 'IN_PROGRESS') AS in_progress,
          SUM(status = 'COMPLETED') AS completed
        FROM service_requests
        WHERE shop_id = ?
        `,
        [shopId]
      ),

      // Total transactions (paid)
      query(
        `
        SELECT COUNT(*) AS count
        FROM payments
        WHERE shop_id = ?
          AND status = 'PAID'
        `,
        [shopId]
      ),

      // Revenue by selected range
      query(
        `
        SELECT
          ${groupBy} AS label,
          COALESCE(SUM(amount), 0) AS revenue
        FROM payments
        WHERE shop_id = ?
          AND status = 'PAID'
          AND ${revenueCondition}
        GROUP BY ${groupBy}
        ORDER BY label
        `,
        [shopId]
      ),

      // Average estimated price
      query(
        `
        SELECT ROUND(AVG(estimated_price), 2) AS avg
        FROM service_requests
        WHERE shop_id = ?
        `,
        [shopId]
      )
    ]);

    // --------------------------------------------------
    // 4. Response (FRONTEND CONTRACT)
    // --------------------------------------------------
    // Warranty claims waiting for an answer (business rule 9: 2 days).
    const warrantyClaims = await query(
      `SELECT id, request_id, created_at,
              COALESCE(reply_due, created_at + INTERVAL 2 DAY) AS reply_due,
              (COALESCE(reply_due, created_at + INTERVAL 2 DAY) < NOW()) AS overdue
         FROM warranty_claims
        WHERE shop_id = ? AND status = 'OPEN'
        ORDER BY created_at ASC`,
      [shopId]
    );

    const [todo, monthSummary, extra] = await Promise.all([todoFor(shopId), monthSummaryFor(shopId), dashboardExtras(shopId, range)]);

    return res.json({
      range,
      // The owner's to-do list and a short month summary (since 2026-12-04).
      todo,
      month: monthSummary,
      ...extra,
      warrantyClaimsWaiting: warrantyClaims.map((c) => ({ ...c, overdue: Boolean(Number(c.overdue)) })),
      clientsThisMonth: clients[0]?.count || 0,
      requestsThisMonth: requests[0]?.count || 0,
      statusBreakdown: {
        pending: statusCounts[0]?.pending || 0,
        accepted: statusCounts[0]?.accepted || 0,
        in_progress: statusCounts[0]?.in_progress || 0,
        completed: statusCounts[0]?.completed || 0
      },
      totalTransactions: transactions[0]?.count || 0,
      revenueByPeriod,
      averageRange: avgRange[0]?.avg || 0
    });

  } catch (err) {
    console.error("❌ Dashboard error:", err);
    return res.status(500).json({ message: "Dashboard load failed" });
  }
};

// --------------------------------------------------
// The owner's to-do list (since 2026-12-04)
// --------------------------------------------------
// What each open repair needs from the shop next, following the repair
// workflow (AGENTS.md section 15): decide, assess, quote, (client approves and
// pays the deposit), assign, start, collect the balance, complete. Repairs
// waiting on the client aren't to-dos; they're counted in `waiting`.
// Plus open disputes and warranty claims (2 days to answer).
const DAY_MS = 24 * 60 * 60 * 1000;

function nextStep(row) {
  if (row.decision === "PENDING") return { kind: "DECIDE", title: "Accept or decline the request" };
  if (!Number(row.has_assessment)) return { kind: "ASSESS", title: "Assess the device" };
  if (!Number(row.has_quote)) return { kind: "QUOTE", title: "Send the quotation" };
  if (row.client_approved === null || row.client_approved === undefined) return { waiting: "approval" };
  if (!row.deposit_paid_at) return { waiting: "deposit" };
  if (!Number(row.assigned)) return { kind: "ASSIGN", title: "Assign a technician" };
  if (row.status !== "IN_PROGRESS") return { kind: "START", title: "Start the repair" };
  if (row.payment_status !== "PAID") return { kind: "BALANCE", title: "Collect the balance" };
  return { kind: "COMPLETE", title: "Mark the repair completed" };
}

async function todoFor(shopId) {
  const [repairs, disputes, claims] = await Promise.all([
    query(
      `SELECT sr.id, sr.decision, sr.status, sr.payment_status, sr.deposit_paid_at, sr.client_approved,
              sr.created_at, sr.updated_at,
              u.first_name AS client_first_name,
              COALESCE(NULLIF(TRIM(CONCAT_WS(' ', d.brand, d.model)), ''), d.name) AS device,
              EXISTS (SELECT 1 FROM request_assessments a WHERE a.request_id = sr.id) AS has_assessment,
              EXISTS (SELECT 1 FROM request_quotations q WHERE q.request_id = sr.id AND q.status <> 'CANCELLED') AS has_quote,
              EXISTS (SELECT 1 FROM request_assignments ra WHERE ra.request_id = sr.id) AS assigned
         FROM service_requests sr
         JOIN users u ON u.id = sr.client_id
         LEFT JOIN devices d ON d.id = sr.device_id
        WHERE sr.shop_id = ?
          AND sr.decision <> 'REJECTED'
          AND (sr.client_approved IS NULL OR sr.client_approved = 1)
          AND sr.status <> 'COMPLETED'
        ORDER BY sr.created_at ASC`,
      [shopId]
    ),
    query(
      `SELECT d.id, d.request_id, d.created_at, u.first_name AS client_first_name,
              COALESCE(NULLIF(TRIM(CONCAT_WS(' ', dv.brand, dv.model)), ''), dv.name) AS device
         FROM disputes d
         JOIN service_requests sr ON sr.id = d.request_id
         JOIN users u ON u.id = d.client_id
         LEFT JOIN devices dv ON dv.id = sr.device_id
        WHERE d.shop_id = ? AND d.status = 'OPEN'
        ORDER BY d.created_at ASC`,
      [shopId]
    ),
    query(
      `SELECT wc.id, wc.request_id, wc.created_at, u.first_name AS client_first_name,
              COALESCE(wc.reply_due, wc.created_at + INTERVAL 2 DAY) AS reply_due,
              COALESCE(NULLIF(TRIM(CONCAT_WS(' ', dv.brand, dv.model)), ''), dv.name) AS device
         FROM warranty_claims wc
         JOIN service_requests sr ON sr.id = wc.request_id
         JOIN users u ON u.id = wc.client_id
         LEFT JOIN devices dv ON dv.id = sr.device_id
        WHERE wc.shop_id = ? AND wc.status = 'OPEN'
        ORDER BY wc.created_at ASC`,
      [shopId]
    ),
  ]);

  const items = [];
  const waiting = { approval: 0, deposit: 0 };
  for (const row of repairs) {
    const step = nextStep(row);
    if (step.waiting) {
      waiting[step.waiting] += 1;
      continue;
    }
    items.push({
      key: `repair-${row.id}-${step.kind}`,
      kind: step.kind,
      title: step.title,
      request_id: row.id,
      device: row.device || null,
      client: row.client_first_name || null,
      since: row.updated_at || row.created_at,
      due: null,
      link: `/business/repairs/${row.id}`,
    });
  }
  for (const row of disputes) {
    items.push({
      key: `dispute-${row.id}`,
      kind: "DISPUTE",
      title: "Reply to a dispute",
      request_id: row.request_id,
      device: row.device || null,
      client: row.client_first_name || null,
      since: row.created_at,
      due: new Date(new Date(row.created_at).getTime() + 2 * DAY_MS),
      link: `/business/disputes/${row.id}`,
    });
  }
  for (const row of claims) {
    items.push({
      key: `claim-${row.id}`,
      kind: "WARRANTY",
      title: "Answer a warranty claim",
      request_id: row.request_id,
      device: row.device || null,
      client: row.client_first_name || null,
      since: row.created_at,
      due: row.reply_due,
      link: `/business/repairs/${row.request_id}`,
    });
  }
  // Deadlines first (soonest), then the oldest work.
  items.sort((a, b) => {
    if (a.due && b.due) return new Date(a.due) - new Date(b.due);
    if (a.due || b.due) return a.due ? -1 : 1;
    return new Date(a.since) - new Date(b.since);
  });
  return { items, waiting };
}

async function monthSummaryFor(shopId) {
  const [[earned], [completed], [created], [rating], [lastMonth]] = await Promise.all([
    query(
      `SELECT COALESCE(SUM(amount), 0) AS total FROM payments
        WHERE shop_id = ? AND status = 'PAID'
          AND paid_at >= DATE_FORMAT(CURDATE(), '%Y-%m-01')`,
      [shopId]
    ),
    query(
      `SELECT COUNT(*) AS n FROM service_requests
        WHERE shop_id = ? AND status = 'COMPLETED'
          AND completed_at >= DATE_FORMAT(CURDATE(), '%Y-%m-01')`,
      [shopId]
    ),
    query(
      `SELECT COUNT(*) AS n FROM service_requests
        WHERE shop_id = ? AND created_at >= DATE_FORMAT(CURDATE(), '%Y-%m-01')`,
      [shopId]
    ),
    query("SELECT ROUND(AVG(rating), 1) AS average, COUNT(*) AS n FROM reviews WHERE shop_id = ?", [shopId]),
    // Last month up to the same day, so the change compares like with like.
    query(
      `SELECT COALESCE(SUM(amount), 0) AS total FROM payments
        WHERE shop_id = ? AND status = 'PAID'
          AND paid_at >= DATE_FORMAT(CURDATE() - INTERVAL 1 MONTH, '%Y-%m-01')
          AND paid_at < NOW() - INTERVAL 1 MONTH`,
      [shopId]
    ),
  ]);
  return {
    earned: Number(earned?.total) || 0,
    earned_last_month: Number(lastMonth?.total) || 0,
    completed: Number(completed?.n) || 0,
    new_requests: Number(created?.n) || 0,
    rating: rating?.n ? Number(rating.average) : null,
    reviews: Number(rating?.n) || 0,
  };
}

// --------------------------------------------------
// Everything else the dashboard shows (since 2026-12-04): shop header,
// alerts, repairs by stage, speed, latest reviews, charts, top services,
// customers, due soon, unread messages, team workload.
// --------------------------------------------------
const RANGE_SQL = {
  week: { from: "CURDATE() - INTERVAL WEEKDAY(CURDATE()) DAY", unit: "day" },
  month: { from: "DATE_FORMAT(CURDATE(), '%Y-%m-01')", unit: "day" },
  year: { from: "DATE_FORMAT(CURDATE(), '%Y-01-01')", unit: "month" },
};

/** Earnings and requests per day (week, month) or per month (year). */
async function chartsFor(shopId, range) {
  const r = RANGE_SQL[range] ?? RANGE_SQL.month;
  const bucket = (col) => (r.unit === "month" ? `DATE_FORMAT(${col}, '%Y-%m')` : `DATE_FORMAT(${col}, '%Y-%m-%d')`);
  const [earnings, requests] = await Promise.all([
    query(
      `SELECT ${bucket("paid_at")} AS bucket, COALESCE(SUM(amount), 0) AS value
         FROM payments WHERE shop_id = ? AND status = 'PAID' AND paid_at >= ${r.from}
        GROUP BY bucket ORDER BY bucket`,
      [shopId]
    ),
    query(
      `SELECT ${bucket("created_at")} AS bucket, COUNT(*) AS value
         FROM service_requests WHERE shop_id = ? AND created_at >= ${r.from}
        GROUP BY bucket ORDER BY bucket`,
      [shopId]
    ),
  ]);
  const rows = (list) => list.map((row) => ({ bucket: String(row.bucket), value: Number(row.value) || 0 }));
  return { unit: r.unit, earnings: rows(earnings), requests: rows(requests) };
}

async function dashboardExtras(shopId, range) {  const [
    [shop], [rejectedServices], stages, [speed], reviews, charts,
    topServices, [customers], dueSoon, messages, team,
  ] = await Promise.all([
    query(
      `SELECT id, name, is_verified, open_time, closing_time, days_from, days_to, open_days
         FROM shops WHERE id = ?`,
      [shopId]
    ),
    query("SELECT COUNT(*) AS n FROM shop_services WHERE shop_id = ? AND review_status = 'REJECTED'", [shopId]),
    query(
      `SELECT
         SUM(decision = 'PENDING' AND (client_approved IS NULL OR client_approved = 1)) AS new_requests,
         SUM(decision = 'ACCEPTED' AND status = 'IN_PROGRESS') AS in_progress,
         SUM(decision = 'ACCEPTED' AND client_approved = 1 AND deposit_paid_at IS NULL AND status <> 'COMPLETED') AS awaiting_payment,
         SUM(status = 'COMPLETED' AND completed_at >= DATE_FORMAT(CURDATE(), '%Y-%m-01')) AS completed_month
         FROM service_requests WHERE shop_id = ?`,
      [shopId]
    ),
    // Last 90 days of completed repairs: average days from request to done,
    // and how many were done by the quoted ready-by date.
    query(
      `SELECT ROUND(AVG(TIMESTAMPDIFF(HOUR, sr.created_at, sr.completed_at)) / 24, 1) AS avg_days,
              SUM(q.estimated_completion_time IS NOT NULL) AS with_date,
              SUM(q.estimated_completion_time IS NOT NULL AND sr.completed_at <= q.estimated_completion_time + INTERVAL 1 DAY) AS on_time,
              COUNT(*) AS n
         FROM service_requests sr
         LEFT JOIN request_quotations q ON q.request_id = sr.id AND q.status <> 'CANCELLED'
        WHERE sr.shop_id = ? AND sr.status = 'COMPLETED' AND sr.completed_at >= NOW() - INTERVAL 90 DAY`,
      [shopId]
    ),
    query(
      `SELECT r.id, r.rating, r.feedback, r.created_at, u.first_name
         FROM reviews r LEFT JOIN users u ON u.id = r.client_id
        WHERE r.shop_id = ? ORDER BY r.created_at DESC LIMIT 3`,
      [shopId]
    ),
    chartsFor(shopId, range),
    query(
      `SELECT ss.id, ss.name, COUNT(*) AS requests
         FROM service_request_items i
         JOIN shop_services ss ON ss.id = i.service_id
         JOIN service_requests sr ON sr.id = i.request_id
        WHERE sr.shop_id = ? AND sr.decision <> 'REJECTED'
        GROUP BY ss.id, ss.name ORDER BY requests DESC, ss.name LIMIT 5`,
      [shopId]
    ),
    // This month's clients: first request at this shop this month = new.
    query(
      `SELECT COALESCE(SUM(first_at >= DATE_FORMAT(CURDATE(), '%Y-%m-01')), 0) AS new_clients,
              COALESCE(SUM(first_at < DATE_FORMAT(CURDATE(), '%Y-%m-01')), 0) AS returning_clients
         FROM (SELECT client_id, MIN(created_at) AS first_at FROM service_requests
                WHERE shop_id = ? GROUP BY client_id
               HAVING MAX(created_at) >= DATE_FORMAT(CURDATE(), '%Y-%m-01')) c`,
      [shopId]
    ),
    // Open repairs whose quoted ready-by date is past or within 3 days.
    query(
      `SELECT sr.id AS request_id, q.estimated_completion_time AS ready_by,
              COALESCE(NULLIF(TRIM(CONCAT_WS(' ', d.brand, d.model)), ''), d.name) AS device,
              u.first_name AS client
         FROM service_requests sr
         JOIN request_quotations q ON q.request_id = sr.id AND q.status <> 'CANCELLED'
         JOIN users u ON u.id = sr.client_id
         LEFT JOIN devices d ON d.id = sr.device_id
        WHERE sr.shop_id = ? AND sr.decision = 'ACCEPTED' AND sr.status <> 'COMPLETED'
          AND sr.client_approved = 1 AND q.estimated_completion_time > '2000-01-01'
          AND q.estimated_completion_time < CURDATE() + INTERVAL 4 DAY
        ORDER BY q.estimated_completion_time ASC LIMIT 6`,
      [shopId]
    ),
    // Chats with unread messages from the client (newest first).
    query(
      `SELECT c.id AS chat_id, c.request_id, u.first_name AS client, c.last_message_at,
              (SELECT m.message_text FROM chat_messages m WHERE m.chat_id = c.id ORDER BY m.timestamp DESC, m.id DESC LIMIT 1) AS last_text,
              (SELECT COUNT(*) FROM chat_messages m WHERE m.chat_id = c.id AND m.is_read = 0 AND m.sender_kind = 'CLIENT') AS unread
         FROM chats c JOIN users u ON u.id = c.client_id
        WHERE c.shop_id = ?
       HAVING unread > 0
        ORDER BY c.last_message_at DESC LIMIT 5`,
      [shopId]
    ),
    query(
      `SELECT e.id, e.first_name, e.role,
              (SELECT COUNT(*) FROM request_assignments ra JOIN service_requests sr ON sr.id = ra.request_id
                WHERE ra.employee_id = e.id AND sr.status <> 'COMPLETED' AND sr.decision = 'ACCEPTED'
                  AND (sr.client_approved IS NULL OR sr.client_approved = 1)) AS open_repairs
         FROM shop_employees e
        WHERE e.shop_id = ? AND e.is_active = 1
        ORDER BY open_repairs DESC, e.first_name`,
      [shopId]
    ),
  ]);

  const alerts = [];
  if (Number(rejectedServices?.n)) {
    const n = Number(rejectedServices.n);
    alerts.push({ key: "services", text: `${n} service${n === 1 ? " was" : "s were"} rejected. Clients can't see ${n === 1 ? "it" : "them"} until fixed.`, action: "Fix", link: "/business/services" });
  }

  const n = (v) => Number(v) || 0;
  return {
    shop: shop ?? null,
    alerts,
    stages: {
      new_requests: n(stages[0]?.new_requests),
      in_progress: n(stages[0]?.in_progress),
      awaiting_payment: n(stages[0]?.awaiting_payment),
      completed_month: n(stages[0]?.completed_month),
    },
    speed: {
      avg_days: speed?.n ? Number(speed.avg_days) : null,
      on_time_pct: n(speed?.with_date) ? Math.round((n(speed.on_time) / n(speed.with_date)) * 100) : null,
      on_time: n(speed?.on_time),
      with_date: n(speed?.with_date),
      sample: n(speed?.n),
    },
    latest_reviews: reviews.map((row) => ({ ...row, feedback: row.feedback ? String(row.feedback).slice(0, 160) : null })),
    charts,
    top_services: topServices.map((row) => ({ ...row, requests: n(row.requests) })),
    customers: { new: n(customers?.new_clients), returning: n(customers?.returning_clients) },
    due_soon: dueSoon,
    messages: messages.map((row) => ({ ...row, unread: n(row.unread), last_text: row.last_text ? String(row.last_text).slice(0, 120) : "" })),
    team: team.map((row) => ({ ...row, open_repairs: n(row.open_repairs) })),
  };
}

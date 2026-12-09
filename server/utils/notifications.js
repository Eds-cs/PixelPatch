// server/utils/notifications.js
// In-app notifications (the bell) for clients and shop owners (since
// 2026-12-04; table: server/sql/2026-12-04_notifications.sql).
//
// Every notify* call is best effort: it never throws, so the action that
// caused it (accepting a repair, a payment, ...) has already succeeded and
// stays that way. Open apps hear about it at once through Socket.IO (each
// signed-in socket joins `user_<id>`, sockets/chatSocket.js).
//
// Never put phone numbers, emails or street addresses in a notification.
import db from "../config/db.js";

const query = (sql, params = []) => db.promise().query(sql, params).then(([rows]) => rows);

let ioRef = null;

/** Called once by sockets/chatSocket.js. */
export function setNotificationIO(io) {
  ioRef = io;
}

const clip = (value, max) => {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
};

const peso = (value) =>
  "₱" + Number(value || 0).toLocaleString("en-PH", { minimumFractionDigits: 0, maximumFractionDigits: 2 });

async function unreadCount(userId) {
  const [row] = await query("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND is_read = 0", [userId]);
  return Number(row?.n) || 0;
}

/** Tells the user's open apps to refresh the bell. */
export async function emitUnread(userId) {
  if (!ioRef || !userId) return;
  try {
    ioRef.to(`user_${Number(userId)}`).emit("notifications_updated", { unread: await unreadCount(userId) });
  } catch (err) {
    console.error("notification emit:", err.code || err.message);
  }
}

/**
 * Saves one notification.
 *   type, title, body, link (an app route)
 *   groupKey  an unread notification with the same key is updated (and
 *             moved to the top) instead of adding another.
 */
export async function notifyUser(userId, { type, title, body = "", link = null, groupKey = null }) {
  const id = Number(userId);
  if (!id || !type || !title) return;
  try {
    const values = [clip(type, 40), clip(title, 150), clip(body, 300), link ? String(link).slice(0, 255) : null];
    let updated = 0;
    if (groupKey) {
      const result = await query(
        `UPDATE notifications SET type = ?, title = ?, message = ?, link = ?, created_at = NOW()
          WHERE user_id = ? AND group_key = ? AND is_read = 0`,
        [...values, id, String(groupKey).slice(0, 100)]
      );
      updated = result.affectedRows;
    }
    if (!updated) {
      await query(
        `INSERT INTO notifications (user_id, type, title, message, link, group_key, is_read, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, NOW())`,
        [id, ...values, groupKey ? String(groupKey).slice(0, 100) : null]
      );
    }
    await emitUnread(id);
  } catch (err) {
    console.error(`notification (${type}):`, err.code || err.message);
  }
}

/** The shop owner's user id, or null. */
async function shopOwnerId(shopId) {
  const [row] = await query("SELECT user_id FROM shops WHERE id = ? LIMIT 1", [shopId]);
  return row?.user_id ?? null;
}

/** Notifies the owner of `shopId`. */
export async function notifyShopOwner(shopId, notification) {
  try {
    const ownerId = await shopOwnerId(shopId);
    if (ownerId) await notifyUser(ownerId, notification);
  } catch (err) {
    console.error(`notification (${notification?.type}):`, err.code || err.message);
  }
}

/** What a notification about a repair needs: client, shop and a device name. */
async function repairContext(requestId) {
  const [row] = await query(
    `SELECT sr.id, sr.client_id, sr.shop_id, s.name AS shop_name, s.user_id AS owner_id,
            u.first_name AS client_first_name,
            COALESCE(NULLIF(TRIM(CONCAT_WS(' ', d.brand, d.model)), ''), d.name) AS device
       FROM service_requests sr
       JOIN shops s ON s.id = sr.shop_id
       JOIN users u ON u.id = sr.client_id
       LEFT JOIN devices d ON d.id = sr.device_id
      WHERE sr.id = ?
      LIMIT 1`,
    [requestId]
  );
  return row ?? null;
}

const clientLink = (id) => `/repair/${id}`;
const shopLink = (id) => `/business/repairs/${id}`;
const what = (row) => (row.device ? `${row.device} · Repair #${row.id}` : `Repair #${row.id}`);

/**
 * Repair events. `event` is one of the keys below; `extra` carries what only
 * the caller knows (amounts, reasons).
 */
const REPAIR_EVENTS = {
  // To the shop owner.
  NEW_REQUEST: (r) => ({ to: "owner", title: "New repair request", body: `${r.client_first_name || "A client"} · ${what(r)}` }),
  QUOTE_APPROVED: (r) => ({ to: "owner", title: "Quotation approved", body: `${r.client_first_name || "The client"} approved the quotation for ${what(r)}` }),
  CLIENT_CANCELLED: (r) => ({ to: "owner", title: "Repair cancelled by the client", body: what(r) }),
  PAYMENT_RECEIVED: (r, x) => ({
    to: "owner",
    title: `${x.kind === "DEPOSIT" ? "Deposit" : x.kind === "BALANCE" ? "Balance" : "Payment"} received · ${peso(x.amount)}`,
    body: what(r),
  }),
  DISPUTE_OPENED: (r) => ({ to: "owner", title: "A client opened a dispute", body: `${what(r)} · reply within 2 days` }),
  DISPUTE_CLIENT_ACCEPTED: (r) => ({ to: "owner", title: "Client accepted your dispute offer", body: what(r) }),
  DISPUTE_CLIENT_REJECTED: (r) => ({ to: "owner", title: "Client declined your dispute offer", body: `${what(r)} · PixelPatch will review it` }),
  WARRANTY_CLAIM: (r) => ({ to: "owner", title: "New warranty claim", body: `${what(r)} · reply within 2 open days` }),
  NEW_REVIEW: (r, x) => ({ to: "owner", title: `New ${x.rating ? `${x.rating}-star ` : ""}review`, body: what(r), link: "/business/reviews" }),

  // To the client.
  REQUEST_ACCEPTED: (r) => ({ to: "client", title: `${r.shop_name} accepted your request`, body: what(r) }),
  REQUEST_REJECTED: (r) => ({ to: "client", title: `${r.shop_name} declined your request`, body: what(r) }),
  REQUEST_WITHDRAWN: (r) => ({ to: "client", title: `${r.shop_name} withdrew from the repair`, body: `${what(r)} · the deposit wasn't paid` }),
  QUOTE_SENT: (r) => ({ to: "client", title: "Your quotation is ready", body: `${r.shop_name} · ${what(r)}` }),
  PAYMENT_DUE: (r, x) => ({ to: "client", title: `Payment due · ${peso(x.amount)}`, body: `${r.shop_name} · ${what(r)}` }),
  REPAIR_STARTED: (r) => ({ to: "client", title: "Repair started", body: `${r.shop_name} · ${what(r)}` }),
  REPAIR_COMPLETED: (r) => ({ to: "client", title: "Your repair is done", body: `${r.shop_name} · ${what(r)}` }),
  DISPUTE_SHOP_REPLIED: (r) => ({ to: "client", title: `${r.shop_name} replied to your dispute`, body: what(r) }),
  WARRANTY_REPAIR_CREATED: (r) => ({ to: "client", title: "Your warranty repair is set up", body: `${r.shop_name} · ${what(r)}` }),
  WARRANTY_DECLINED: (r) => ({ to: "client", title: `${r.shop_name} declined your warranty claim`, body: `${what(r)} · you can ask PixelPatch to review it` }),

  // An admin's decision: both sides.
  DISPUTE_DECIDED: (r) => ({ to: "both", title: "PixelPatch decided the dispute", body: what(r) }),
  WARRANTY_DECIDED: (r) => ({ to: "both", title: "PixelPatch decided the warranty claim", body: what(r) }),
};

/**
 * notifyRepair(requestId, "QUOTE_SENT"), notifyRepair(id, "PAYMENT_RECEIVED",
 * { kind, amount }), notifyRepair(id, "DISPUTE_OPENED", { disputeId }).
 */
export async function notifyRepair(requestId, event, extra = {}) {
  const build = REPAIR_EVENTS[event];
  if (!build) return;
  try {
    const row = await repairContext(requestId);
    if (!row) return;
    const n = build(row, extra);
    // Disputes have their own business page; the client sees them on the repair.
    const ownerLink = n.link || (extra.disputeId ? `/business/disputes/${extra.disputeId}` : shopLink(row.id));
    if (n.to === "owner" || n.to === "both") {
      await notifyUser(row.owner_id, { type: event, title: n.title, body: n.body, link: ownerLink });
    }
    if (n.to === "client" || n.to === "both") {
      await notifyUser(row.client_id, { type: event, title: n.title, body: n.body, link: clientLink(row.id) });
    }
  } catch (err) {
    console.error(`notification (${event}):`, err.code || err.message);
  }
}

/** An admin approved or rejected shop services: one notification per shop owner. */
export async function notifyServiceReview(serviceIds, approved) {
  try {
    const ids = [...new Set((serviceIds ?? []).map(Number))].filter((id) => Number.isSafeInteger(id) && id > 0);
    if (!ids.length) return;
    const rows = await query(
      `SELECT ss.name, s.user_id AS owner_id
         FROM shop_services ss JOIN shops s ON s.id = ss.shop_id
        WHERE ss.id IN (${ids.map(() => "?").join(",")})`,
      ids
    );
    const byOwner = new Map();
    for (const row of rows) byOwner.set(row.owner_id, [...(byOwner.get(row.owner_id) ?? []), row.name]);
    for (const [ownerId, names] of byOwner) {
      const one = names.length === 1;
      await notifyUser(ownerId, {
        type: approved ? "SERVICE_APPROVED" : "SERVICE_REJECTED",
        title: approved
          ? one ? `"${clip(names[0], 60)}" is live` : `${names.length} services are live`
          : one ? `"${clip(names[0], 60)}" was rejected` : `${names.length} services were rejected`,
        body: approved ? "Clients can now choose it when they request a repair." : "Open Services to see why and fix it.",
        link: "/business/services",
      });
    }
  } catch (err) {
    console.error("notification (SERVICE_REVIEW):", err.code || err.message);
  }
}

/** notifyRepair for a dispute's repair; the shop's link opens the dispute. */
export async function notifyDispute(disputeId, event) {
  try {
    const [row] = await query("SELECT request_id FROM disputes WHERE id = ? LIMIT 1", [disputeId]);
    if (row) await notifyRepair(row.request_id, event, { disputeId: Number(disputeId) });
  } catch (err) {
    console.error(`notification (${event}):`, err.code || err.message);
  }
}

/**
 * A chat message: tells the other side, one unread notification per chat.
 * `message` is the saved row (contact details already hidden).
 */
export async function notifyChatMessage(message) {
  try {
    if (!message?.chat_id || message.sender_kind === "SYSTEM") return;
    const [chat] = await query(
      `SELECT c.id, c.client_id, c.request_id, c.handler_employee_id, s.user_id AS owner_id, s.name AS shop_name,
              u.first_name AS client_first_name
         FROM chats c
         JOIN shops s ON s.id = c.shop_id
         JOIN users u ON u.id = c.client_id
        WHERE c.id = ?
        LIMIT 1`,
      [message.chat_id]
    );
    if (!chat) return;
    const preview = clip(message.message_text, 120);
    const where = chat.request_id ? ` · Repair #${chat.request_id}` : "";
    if (message.sender_kind === "CLIENT") {
      // A chat handed to a member is theirs to answer (staff aren't notified yet).
      if (chat.handler_employee_id) return;
      await notifyUser(chat.owner_id, {
        type: "NEW_MESSAGE",
        title: `Message from ${chat.client_first_name || "a client"}${where}`,
        body: preview,
        link: `/chat/${chat.id}`,
        groupKey: `chat:${chat.id}`,
      });
    } else {
      await notifyUser(chat.client_id, {
        type: "NEW_MESSAGE",
        title: `Message from ${chat.shop_name}${where}`,
        body: preview,
        link: `/chat/${chat.id}`,
        groupKey: `chat:${chat.id}`,
      });
    }
  } catch (err) {
    console.error("notification (NEW_MESSAGE):", err.code || err.message);
  }
}

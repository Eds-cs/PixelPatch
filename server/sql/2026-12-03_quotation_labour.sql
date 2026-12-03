-- 2026-12-03: "Labour / custom work" on quotations.
-- labor_fee (whole pesos, existed but was always 0) now holds the shop's
-- labour or custom-work charge and is part of estimated_cost; labor_note
-- describes it. Lets a shop price a request whose client chose
-- "Something else / not sure" (no listed service fits).
ALTER TABLE request_quotations
  ADD COLUMN labor_note VARCHAR(120) NULL DEFAULT NULL AFTER labor_fee;

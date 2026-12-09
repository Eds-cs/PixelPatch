-- 2026-12-04: the days a shop is open, as a set ("Mon,Wed,Fri") instead of
-- only a range. The become-a-partner form now has one row of day buttons.
-- NULL = an older shop: its days come from days_from .. days_to (which may be
-- "Monday" or "Mon"). days_from / days_to are still written (first and last
-- open day) for anything that reads them. Helpers: server/utils/openDays.js,
-- lib/openDays.js.
ALTER TABLE shops
  ADD COLUMN open_days VARCHAR(30) NULL DEFAULT NULL AFTER days_to;

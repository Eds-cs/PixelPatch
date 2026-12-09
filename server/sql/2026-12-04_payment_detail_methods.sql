-- 2026-12-04: record how a client really paid.
-- Xendit's checkout offers every method switched on in the account (cards,
-- e-wallets, online banking, QR Ph, over-the-counter, pay later), but
-- payment_details.method only knew GCASH, MAYA and CARD, so the webhook
-- saved everything else as CARD. New values:
--   EWALLET   another e-wallet (GrabPay, ShopeePay, ...)
--   BANK      online banking, direct debit or a bank transfer
--   QRPH      QR Ph scanned from a bank or wallet app
--   OTC       over the counter (7-Eleven, Cebuana, ECPay, ...)
--   PAYLATER  pay-later providers (Billease, ...)
--   OTHER     a method Xendit adds later
-- Existing rows keep their value (old non-GCash rows may say CARD wrongly).
--
-- Apply BEFORE deploying the matching webhook change
-- (server/controllers/xenditWebhookController.js), or a paid invoice using a
-- new method fails to settle.
ALTER TABLE payment_details
  MODIFY COLUMN method ENUM('GCASH','MAYA','CARD','EWALLET','BANK','QRPH','OTC','PAYLATER','OTHER') NOT NULL;

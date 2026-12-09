-- 2026-12-09: tablets are a device type of their own.
-- Shops can list Tablet services (shop_services.category = 'TABLET'), but a
-- client could only add a Phone, Laptop or Desktop. Adds TABLET to
-- devices.device_type; existing rows are unchanged.
ALTER TABLE devices
  MODIFY device_type ENUM('PHONE','TABLET','LAPTOP','DESKTOP') NULL DEFAULT NULL;

// Latest approved price per supplier and item, with its reason (the item's "latest price").
import { defineEventHandler } from 'h3'
import { requireUser } from '../../utils/auth'
import { getDb } from '../../utils/db'

export default defineEventHandler((event) => {
  requireUser(event, ['item_manager', 'admin', 'procurement'])
  const rows = getDb().prepare(`SELECT s.id, s.vendor, COALESCE(v.name, s.vendor) AS vendor_name, s.material, COALESCE(m.description, s.material) AS description,
      s.price, s.currency, s.per, s.effective_date, s.reason_code, s.reason, s.decided_at, s.sap_exported_at, s.sap_export_file
    FROM submissions s LEFT JOIN vendors v ON v.lifnr = s.vendor LEFT JOIN materials m ON m.matnr = s.material
    WHERE s.status = 'approved' AND s.id = (SELECT s2.id FROM submissions s2 WHERE s2.vendor = s.vendor AND s2.material = s.material AND s2.status = 'approved' ORDER BY s2.effective_date DESC, s2.id DESC LIMIT 1)
    ORDER BY s.material, vendor_name`).all()
  return { prices: rows }
})

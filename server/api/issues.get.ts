// Data problems found by the import (unknown suppliers and items are flagged here, not dropped).
import { defineEventHandler } from 'h3'
import { requireUser } from '../utils/auth'
import { getDb } from '../utils/db'

export default defineEventHandler((event) => {
  requireUser(event, ['item_manager', 'admin', 'procurement'])
  const db = getDb()
  return {
    run: db.prepare(`SELECT id, started_at, finished_at, status, sample, costing_date, counts, message FROM import_runs ORDER BY id DESC LIMIT 1`).get() ?? null,
    issues: db.prepare(`SELECT kind, severity, message, src_file, src_sheet, src_row, material, product, vendor FROM import_issues
      ORDER BY CASE severity WHEN 'error' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END, kind, id LIMIT 2000`).all(),
  }
})

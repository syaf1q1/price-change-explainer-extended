// Builds product reports from the database for the API routes.
import { createError } from 'h3'
import { getDb, todayMY } from './db'
import { loadLegacy, type Legacy } from './costing'
import { compareProduct } from './compare'
import { approvedPrices, submissionInfo } from './workflow'

export function legacyOr503(): Legacy {
  const L = loadLegacy(getDb())
  if (!L) throw createError({ statusCode: 503, statusMessage: 'The legacy files have not been imported yet. Ask the administrator to run the import.' })
  return L
}

export function defaultAsOf(): string {
  const latest = getDb().prepare(`SELECT MAX(effective_date) AS d FROM submissions WHERE status = 'approved'`).get() as { d: string | null }
  const today = todayMY()
  return latest.d && latest.d > today ? latest.d : today
}

export function productReport(product: string, asOf?: string) {
  const L = legacyOr503()
  const date = asOf ?? defaultAsOf()
  const rep = compareProduct(L, product, date, approvedPrices(), submissionInfo())
  if (!rep) throw createError({ statusCode: 404, statusMessage: 'Product not found in the SAP costed BOM' })
  return rep
}

// Product list for procurement: last year, SAP today and re-costed with approved submissions.
import { defineEventHandler, getQuery } from 'h3'
import { requireUser } from '../utils/auth'
import { legacyOr503, defaultAsOf } from '../utils/reports'
import { compareProduct } from '../utils/compare'
import { approvedPrices, submissionInfo } from '../utils/workflow'
import { reproductionCheck } from '../utils/costing'

export default defineEventHandler((event) => {
  requireUser(event, ['procurement', 'item_manager', 'admin'])
  const L = legacyOr503()
  const q = String(getQuery(event).asOf ?? '')
  const asOf = /^\d{4}-\d{2}-\d{2}$/.test(q) ? q : defaultAsOf()
  const approved = approvedPrices()
  const info = submissionInfo()
  const products = [...L.products.keys()].map((p) => {
    const r = compareProduct(L, p, asOf, approved, info)!
    return { product: p, description: r.description, old: r.totals.old, sap: r.totals.sap, recost: r.totals.recost, deltaYear: r.deltas.year, deltaSubmissions: r.deltas.submissions, deltaTotal: r.deltas.total, deltaTotalPct: r.deltas.totalPct, hasOldBom: r.hasOldBom }
  })
  return { asOf, costingDate: L.costingDate, reproduction: reproductionCheck(L), approvedCount: approved.length, products }
})

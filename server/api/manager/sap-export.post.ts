// Export approved prices as a file the item manager enters into SAP (the system cannot write to SAP).
import { defineEventHandler, getQuery, setResponseHeader } from 'h3'
import { requireUser } from '../../utils/auth'
import { sapExport } from '../../utils/workflow'

export default defineEventHandler((event) => {
  const user = requireUser(event, ['item_manager'])
  const onlyNew = getQuery(event).all !== '1'
  const r = sapExport(event, user, onlyNew)
  setResponseHeader(event, 'Content-Type', 'text/csv; charset=utf-8')
  setResponseHeader(event, 'Content-Disposition', `attachment; filename="${r.file}"`)
  setResponseHeader(event, 'X-Row-Count', String(r.count))
  return r.csv
})

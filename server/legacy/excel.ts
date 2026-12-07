// Small wrapper over exceljs so the readers see plain cell values.
// Formulas are never run: a formula cell is returned as its text ('=...'). Cells covered by a merge
// (not the top-left one) read as empty, like the sheet shows them.
import ExcelJS from 'exceljs'

export type CellValue = string | number | boolean | Date | null

export async function openWorkbook(path: string): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.readFile(path)
  return wb
}

export function cell(ws: ExcelJS.Worksheet, r: number, c: number): CellValue {
  const cl = ws.getRow(r).getCell(c)
  if (cl.isMerged && cl.master && cl.master.address !== cl.address) return null
  const v = cl.value as unknown
  if (v === null || v === undefined) return null
  if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' || v instanceof Date) return v
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>
    if ('formula' in o || 'sharedFormula' in o) return '=' + String(o.formula ?? o.sharedFormula ?? '')
    if ('richText' in o) return (o.richText as { text: string }[]).map(t => t.text).join('')
    if ('text' in o) return String(o.text)
    if ('error' in o) return null
  }
  return String(v)
}

export function fillColour(ws: ExcelJS.Worksheet, r: number, c: number): string | null {
  const f = ws.getRow(r).getCell(c).fill as ExcelJS.FillPattern | undefined
  if (!f || f.type !== 'pattern' || f.pattern !== 'solid') return null
  return (f.fgColor?.argb ?? '').toUpperCase() || null
}

export const lastRow = (ws: ExcelJS.Worksheet) => ws.rowCount
export const lastCol = (ws: ExcelJS.Worksheet) => ws.columnCount

// Cut the small fictional sample (SUBMISSION 3.6) from the course's legacy folders. Never edit the
// sample by hand: run this again.
//   node sample_data/make-sample.mjs --exports <legacy>/exports --company <legacy>/company_files
// Keeps 3 finished products and only the items, suppliers, price lists and old BOM sheets they use.
// Products 200009-200012 are kept out: they are the unseen evaluation products.
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const PRODUCTS = ['200001', '200003', '200006']
const HELD_OUT = ['200009', '200010', '200011', '200012']

const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, all) => (v.startsWith('--') ? [...a, [v.slice(2), all[i + 1]]] : a), []))
if (!args.exports || !args.company) {
  console.error('usage: node sample_data/make-sample.mjs --exports <folder> --company <folder>')
  process.exit(2)
}
if (PRODUCTS.some(p => HELD_OUT.includes(p))) throw new Error('A held-out evaluation product is in the sample')

const here = dirname(fileURLToPath(import.meta.url))
const outExports = join(here, 'exports')
const outCompany = join(here, 'company_files')
rmSync(outExports, { recursive: true, force: true })
rmSync(outCompany, { recursive: true, force: true })
mkdirSync(outExports, { recursive: true })

const strip = s => (s || '').trim().replace(/^0+/, '')
const read = f => readFileSync(join(args.exports, f), 'latin1').split(/\r?\n/)
const write = (f, lines) => writeFileSync(join(outExports, f), lines.join('\r\n'), 'latin1')
const isData = cells => /^\d/.test(cells[0] || '')

// components of the chosen products
const materials = new Set()
for (const line of read('SAP_EXPORT_COSTED_BOM.csv')) {
  const c = line.split(';')
  if (isData(c) && PRODUCTS.includes(strip(c[0]))) materials.add(strip(c[3]))
}
// vendors that quote those components
const vendors = new Set()
for (const line of read('SAP_EXPORT_PRICE_CONDITIONS.csv')) {
  const c = line.split(';')
  if (isData(c) && materials.has(strip(c[2]))) vendors.add(strip(c[0]))
}

function filterReport(file, keep) {
  write(file, read(file).filter((line) => {
    const c = line.split(';')
    if (line.startsWith('*')) {
      const m = /0*(\d{6})\s*:/.exec(line)
      return m ? PRODUCTS.includes(m[1]) : false
    }
    return isData(c) ? keep(c) : true
  }))
}
filterReport('SAP_EXPORT_BOM.csv', c => PRODUCTS.includes(strip(c[0])))
filterReport('SAP_EXPORT_COSTED_BOM.csv', c => PRODUCTS.includes(strip(c[0])))
filterReport('SAP_EXPORT_PRICE_CONDITIONS.csv', c => materials.has(strip(c[2])))

function filterSe16(file, column, keep) {
  const lines = read(file)
  let header = null
  const out = []
  for (const line of lines) {
    const parts = line.split('\t')
    if (!header) {
      if (parts.length > 2 && parts.every(p => !p.trim() || /^[A-Z0-9_]+$/.test(p.trim()))) header = parts.map(p => p.trim())
      out.push(line)
      continue
    }
    if (!line.trim()) { out.push(line); continue }
    if (keep(strip(parts[header.indexOf(column)]))) out.push(line)
  }
  const kept = out.filter(l => l.split('\t').length > 2).length - 1
  write(file, out.map(l => l.replace(/(Number of entries selected:\s*)\d+/, `$1${kept}`)))
}
filterSe16('SE16_MARA.txt', 'MATNR', m => materials.has(m) || PRODUCTS.includes(m))
filterSe16('SE16_LFA1.txt', 'LIFNR', v => vendors.has(v))
filterSe16('SE16_TCURR.txt', 'FCURR', () => true)

function copyMatching(subNames, test) {
  const sub = subNames.find(n => existsSync(join(args.company, n)))
  if (!sub) throw new Error(`company folder has none of ${subNames.join(', ')}`)
  mkdirSync(join(outCompany, sub), { recursive: true })
  let n = 0
  for (const f of readdirSync(join(args.company, sub))) {
    if (f.toLowerCase().endsWith('.xlsx') && test(f)) { copyFileSync(join(args.company, sub, f), join(outCompany, sub, f)); n++ }
  }
  return n
}
const nPl = copyMatching(['price_lists'], f => materials.has(strip((/PriceList_(\d+)_/i.exec(f) || [])[1])))
const nOb = copyMatching(['Old Product Bom'], f => PRODUCTS.includes(strip((/_(\d{6,})_/.exec(f) || [])[1])))
console.log(`sample: ${PRODUCTS.length} products, ${materials.size} items, ${vendors.size} suppliers, ${nPl} price lists, ${nOb} old BOM files`)

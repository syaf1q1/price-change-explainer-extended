// AI answer for the procurement page (PR-12).
// - payload: only the fields needed (no vendor numbers, file paths, e-mails or people);
// - the AI groups reason ids into themes and writes sentences; every id, number and quote is checked here;
// - ringgit per theme is summed in code; the supplier's words shown to the user are read from the data;
// - on timeout, error, invalid output, cap or missing key: the program's own answer (same numbers).
import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import Decimal from 'decimal.js'
import type { ProductReport, Reason } from './compare'
import { THEMES } from './reasons'
import type { LlmError } from './llm';
import { chatJson } from './llm'

export const USABLE = new Set(['ok', 'uncertain'])
const D = (v: Decimal.Value) => new Decimal(v)
const r4 = (x: Decimal) => x.toDecimalPlaces(4).toFixed(4)

export interface Prompt { version: string, system: string, user: string }

export async function loadPrompt(): Promise<Prompt> {
  let text: string | null = null
  // In the built server the prompt is bundled as a server asset (nuxt.config serverAssets), so it is
  // found wherever the app is started from. Unit tests run outside Nitro and read the file instead.
  if (typeof useStorage === 'function') {
    const v = await useStorage('assets:prompts').getItem('explain-v1.md')
    if (v) text = typeof v === 'string' ? v : Buffer.from(v as Uint8Array).toString('utf8')
  }
  if (!text) {
    const p = resolve('prompts/explain-v1.md')
    if (existsSync(p)) text = readFileSync(p, 'utf8')
  }
  if (!text) throw new Error('prompt file missing')
  const version = /# version:\s*(\S+)/.exec(text)?.[1] ?? 'unknown'
  const system = text.split('## system')[1]!.split('## user')[0]!.trim()
  const user = text.split('## user')[1]!.trim()
  return { version, system, user }
}

const changed = (rep: ProductReport) => rep.items.filter(i => !D(i.deltaYear).isZero() || !D(i.deltaSubmissions).isZero())

export function buildPayload(rep: ProductReport) {
  const used = new Set<string>()
  const drv = (ds: ProductReport['items'][number]['driversYear']) => ds.map((d) => {
    d.reasonIds.forEach(id => used.add(id))
    return {
      kind: d.kind, supplier: d.supplier, contribution_myr: d.contribution, price_effect_myr: d.priceEffect, fx_effect_myr: d.fxEffect,
      price_change_pct: d.priceChangePct, reason_ids: d.reasonIds, price_conflict_between_excel_and_sap: d.conflict ? true : undefined,
      note: d.unexplained ?? d.note,
    }
  })
  const items = changed(rep).map(i => ({
    material: i.material, description: i.description, status: i.status,
    year_change_myr: i.deltaYear, submissions_change_myr: i.deltaSubmissions,
    unit_cost_last_year_myr: i.oldUnit, unit_cost_sap_today_myr: i.sapUnit, unit_cost_recosted_myr: i.recostUnit,
    drivers_year: drv(i.driversYear), drivers_submissions: drv(i.driversSubmissions),
  }))
  const reasons: Record<string, unknown> = {}
  for (const id of used) {
    const r = rep.reasons[id]!
    reasons[id] = {
      material: r.material, supplier: r.supplier, effective: r.effective, from: r.kind === 'remark' ? 'price list' : 'approved submission',
      text: r.text ?? '', quality: r.reading.quality, price_change_pct: r.changePct, contribution_myr: r.contribution,
    }
  }
  return {
    product: rep.product, description: rep.description,
    last_year_costing_date: rep.dates.old, sap_costing_date: rep.dates.sap, as_of: rep.dates.asOf,
    cost_last_year_myr: rep.totals.old, cost_sap_today_myr: rep.totals.sap, cost_recosted_myr: rep.totals.recost,
    change_year_myr: rep.deltas.year, change_year_pct: rep.deltas.yearPct,
    change_submissions_myr: rep.deltas.submissions, change_submissions_pct: rep.deltas.submissionsPct,
    change_total_myr: rep.deltas.total, change_total_pct: rep.deltas.totalPct,
    items, reasons, data_problems: rep.cautions.length ? ['Excel and SAP prices disagree for some suppliers; SAP\'s price is used'] : [],
  }
}

// ----------------------------------------------------------------- checking the AI's answer
const NUM = /(?<![A-Za-z0-9])[-+]?\d+(?:[.,]\d+)?/g

function allowedNumbers(payload: unknown): Set<string> {
  const allowed = new Set(['2024', '2025', '2026', '2027', '1', '2', '3', '50', '100', '1000'])
  const walk = (x: unknown): void => {
    if (x === null || x === undefined || typeof x === 'boolean') return
    if (typeof x === 'number' || (typeof x === 'string' && /^[-+]?\d+(\.\d+)?$/.test(x))) {
      const v = Math.abs(Number(x))
      for (const s of [String(x).replace(/^[-+]/, ''), String(v), v.toFixed(0), v.toFixed(1), v.toFixed(2), v.toFixed(3), v.toFixed(4)]) allowed.add(s)
      return
    }
    if (typeof x === 'string') { for (const m of x.match(NUM) ?? []) allowed.add(m.replace(/^[-+]/, '')); return }
    if (Array.isArray(x)) { x.forEach(walk); return }
    if (typeof x === 'object') for (const [k, v] of Object.entries(x as object)) { walk(k); walk(v) }
  }
  walk(payload)
  return allowed
}

const trimZeros = (s: string) => (s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s)

function numbersOk(text: string, allowed: Set<string>): boolean {
  const trimmed = new Set([...allowed].map(trimZeros))
  for (const raw of text.match(NUM) ?? []) {
    const n = raw.replace(/^[-+]/, '').replace(',', '.')
    if (!allowed.has(n) && !trimmed.has(trimZeros(n))) return false
  }
  return true
}

const clean = (s: unknown, max: number) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max)

export interface CheckedAnswer {
  headline: string | null
  themes: { theme: string, reasonIds: string[], summary: string }[]
  items: Record<string, { explanation: string, reasonIds: string[] }>
  unexplained: { material: string, note: string }[]
  cautions: string[]
}

export function validate(raw: string, payload: ReturnType<typeof buildPayload>, rep: ProductReport): { answer: CheckedAnswer | null, problems: string[] } {
  const problems: string[] = []
  let data: Record<string, unknown>
  try { data = JSON.parse(raw) }
  catch { return { answer: null, problems: ['The AI answer was not valid JSON'] } }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { answer: null, problems: ['The AI answer was not a JSON object'] }
  const allowed = allowedNumbers(payload)
  const reasons = payload.reasons as Record<string, { material: string, quality: string, contribution_myr: string, text: string }>
  const okId = (id: string, mat: string | null, where: string): boolean => {
    const r = reasons[id]
    if (!r) { problems.push(`${where} cited ${id}, which does not exist; removed`); return false }
    if (mat && r.material !== mat) { problems.push(`${where} cited ${id}, which belongs to another item; removed`); return false }
    if (!USABLE.has(r.quality)) { problems.push(`${where} cited ${id}, a ${r.quality} reason, as a reason; removed`); return false }
    if (D(r.contribution_myr || 0).abs().lt('0.00005')) { problems.push(`${where} cited ${id}, a price step that did not change the cost; removed`); return false }
    return true
  }
  const out: CheckedAnswer = { headline: null, themes: [], items: {}, unexplained: [], cautions: [] }
  const h = clean(data.headline, 600)
  if (h && numbersOk(h, allowed)) out.headline = h
  else if (h) problems.push('The headline used a number that is not in the data; the program\'s headline is shown')

  const usedIds = new Set<string>()
  for (const t of Array.isArray(data.themes) ? data.themes : []) {
    if (!t || typeof t !== 'object') continue
    const tt = t as Record<string, unknown>
    const ids = (Array.isArray(tt.reason_ids) ? tt.reason_ids : []).filter((x): x is string => typeof x === 'string')
    const good = ids.filter(i => !usedIds.has(i) && okId(i, null, `Theme '${clean(tt.theme, 40)}'`))
    good.forEach(i => usedIds.add(i))
    let summary = clean(tt.summary, 300)
    if (summary && !numbersOk(summary, allowed)) { problems.push(`Theme '${clean(tt.theme, 40)}' summary used a number not in the data; dropped`); summary = '' }
    if (good.length) out.themes.push({ theme: clean(tt.theme, 60) || 'Other', reasonIds: good, summary })
  }
  const mats = new Set((payload.items as { material: string }[]).map(i => i.material))
  for (const it of Array.isArray(data.items) ? data.items : []) {
    if (!it || typeof it !== 'object') continue
    const ii = it as Record<string, unknown>
    const mat = String(ii.material ?? '')
    if (!mats.has(mat)) { problems.push(`The AI wrote about material ${clean(mat, 20)}, which is not a changed item; ignored`); continue }
    const ids = (Array.isArray(ii.reason_ids) ? ii.reason_ids : []).filter((x): x is string => typeof x === 'string' && okId(x, mat, mat))
    let text = clean(ii.explanation, 400)
    if (text && !numbersOk(text, allowed)) { problems.push(`${mat}: explanation used a number not in the data; replaced`); text = '' }
    for (const q of text.matchAll(/["“']([^"”']{4,})["”']/g)) {
      // a quote must be words a supplier really wrote for this item (cited, or mentioned as not usable)
      if (!Object.values(reasons).some(r => r.material === mat && (r.text || '').toLowerCase().includes(q[1]!.toLowerCase()))) {
        problems.push(`${mat}: explanation quoted words no supplier wrote for this item; replaced`)
        text = ''
        break
      }
    }
    out.items[mat] = { explanation: text, reasonIds: ids }
  }
  for (const u of Array.isArray(data.unexplained) ? data.unexplained : []) {
    const uu = u as Record<string, unknown>
    if (uu && mats.has(String(uu.material))) out.unexplained.push({ material: String(uu.material), note: clean(uu.note, 200) })
  }
  for (const c of Array.isArray(data.cautions) ? data.cautions : []) {
    const s = clean(c, 300)
    if (s && numbersOk(s, allowed)) out.cautions.push(s)
  }
  void rep
  return { answer: out, problems }
}

// ----------------------------------------------------------------- final answer (AI or program)
export interface ThemeRow { theme: string, summary: string, reasonIds: string[], contribution: string, source: string }
export interface Answer {
  mode: 'ai' | 'fallback'
  headline: string
  headlineBy: 'ai' | 'program'
  themes: ThemeRow[]
  items: Record<string, { explanation: string, reasonIds: string[], by: 'ai' | 'program' }>
  unexplained: { material: string, description: string, amount: string }[]
  cautions: string[]
  problems: string[]
  meta: { model?: string, seconds?: number, tokensIn?: number, tokensOut?: number, costUsd?: number, promptVersion?: string, fallbackReason?: string, fallbackCode?: string }
}

const usable = (r: Reason) => USABLE.has(r.reading.quality) && D(r.contribution).abs().gte('0.00005')

function programThemes(rep: ProductReport): { theme: string, reasonIds: string[], summary: string }[] {
  const groups = new Map<string, string[]>()
  for (const r of Object.values(rep.reasons)) if (usable(r)) groups.set(r.reading.theme, [...(groups.get(r.reading.theme) ?? []), r.id])
  return [...groups.entries()].map(([t, ids]) => ({ theme: THEMES[t] ?? 'Other', reasonIds: ids, summary: '' }))
}

function themeRows(rep: ProductReport, groups: { theme: string, reasonIds: string[], summary: string }[]): ThemeRow[] {
  const rows: ThemeRow[] = groups.map(g => ({
    theme: g.theme, summary: g.summary, reasonIds: g.reasonIds,
    contribution: r4(g.reasonIds.reduce((s, id) => s.plus(rep.reasons[id]?.contribution ?? 0), D(0))),
    source: g.reasonIds.some(id => id.startsWith('S')) ? (g.reasonIds.some(id => id.startsWith('R')) ? 'price lists and approved submissions' : 'approved submissions') : 'price lists',
  }))
  let fx = D(0), mix = D(0), qty = D(0), other = D(0), unexplained = D(0)
  const otherIds: string[] = []
  const cited = new Set(groups.flatMap(g => g.reasonIds))
  for (const it of rep.items) {
    for (const d of [...it.driversYear, ...it.driversSubmissions]) {
      if (d.kind === 'supplier') {
        fx = fx.plus(d.fxEffect ?? 0)
        const evs = d.reasonIds.map(id => rep.reasons[id]!).filter(Boolean)
        if (!evs.length) unexplained = unexplained.plus(d.priceEffect ?? 0)
        for (const r of evs) {
          if (cited.has(r.id)) continue
          if (usable(r)) { other = other.plus(r.contribution); if (!otherIds.includes(r.id)) otherIds.push(r.id) }
          else unexplained = unexplained.plus(r.contribution)
        }
        // part of the price effect not allocated to any step (e.g. steps that cancel out)
        const allocated = evs.reduce((s, r) => s.plus(r.contribution), D(0))
        if (evs.length) unexplained = unexplained.plus(D(d.priceEffect ?? 0).minus(allocated))
      }
      else if (d.kind === 'supplier_mix') mix = mix.plus(d.contribution)
      else if (d.kind === 'quantity' || d.kind === 'component_added' || d.kind === 'component_removed') qty = qty.plus(d.contribution)
      else if (d.kind === 'unexplained') unexplained = unexplained.plus(d.contribution)
    }
  }
  const add = (theme: string, v: Decimal, source: string, summary: string, ids: string[] = []) => { if (v.abs().gte('0.00005')) rows.push({ theme, summary, reasonIds: ids, contribution: r4(v), source }) }
  const otherSource = otherIds.some(id => id.startsWith('S')) ? (otherIds.some(id => id.startsWith('R')) ? 'price lists and approved submissions' : 'approved submissions') : 'price lists'
  add('Other recorded reasons', other, otherSource, 'Usable reasons the AI did not place under a theme; each is linked below', otherIds.sort((a, b) => a.localeCompare(b, 'en', { numeric: true })))
  add('Exchange rates', fx, 'SAP exchange rates (SE16_TCURR) and last year\'s FX sheet', 'Change in the MYR rate of foreign-currency suppliers')
  add('Change in the list of suppliers', mix, 'SAP price conditions', 'The average now covers a different set of suppliers')
  add('Quantity or BOM change', qty, 'SAP BOM vs last year\'s sheet', '')
  add('No reason recorded', unexplained, 'price lists', 'Price changed but the reason is blank, vague, contradictory or missing')
  return rows.sort((a, b) => D(b.contribution).abs().cmp(D(a.contribution).abs()))
}

function unexplainedItems(rep: ProductReport) {
  const out: Answer['unexplained'] = []
  for (const it of rep.items) {
    let amount = D(0)
    for (const d of [...it.driversYear, ...it.driversSubmissions]) {
      if (d.kind === 'unexplained') amount = amount.plus(d.contribution)
      if (d.kind === 'supplier' && d.unexplained) amount = amount.plus(d.priceEffect ?? 0)
    }
    if (amount.abs().gte('0.005')) out.push({ material: it.material, description: it.description, amount: r4(amount) })
  }
  return out
}

function programHeadline(rep: ProductReport, rows: ThemeRow[]): string {
  const top = rows.filter(r => D(r.contribution).times(rep.deltas.total ?? rep.deltas.submissions).gt(0)).slice(0, 3)
  const themes = top.map(r => `${r.theme.toLowerCase()} (${D(r.contribution).gte(0) ? '+' : ''}${r.contribution} MYR)`).join(', ')
  const parts = [`${rep.description} material cost`]
  if (rep.totals.old) parts.push(`was ${rep.totals.old} MYR last year (${rep.dates.old}),`)
  parts.push(`is ${rep.totals.sap} MYR in SAP today (${rep.dates.sap})`)
  if (!D(rep.deltas.submissions).isZero()) parts.push(`and ${rep.totals.recost} MYR with the approved submissions effective by ${rep.dates.asOf}`)
  return parts.join(' ') + '.' + (themes ? ` Biggest reasons: ${themes}.` : '')
}

export function programItemText(rep: ProductReport, material: string): { explanation: string, reasonIds: string[] } {
  const it = rep.items.find(i => i.material === material)!
  const ids = [...it.driversYear, ...it.driversSubmissions].flatMap(d => d.reasonIds).filter(id => usable(rep.reasons[id]!))
  const words = ids.slice(0, 3).map(id => `"${rep.reasons[id]!.text}" (${rep.reasons[id]!.supplier})`)
  return { explanation: words.length ? `Suppliers said: ${words.join('; ')}.` : 'No usable reason recorded for this change.', reasonIds: ids }
}

export function fallbackAnswer(rep: ProductReport, why: string, code = 'fallback'): Answer {
  const rows = themeRows(rep, programThemes(rep))
  const items: Answer['items'] = {}
  for (const it of changed(rep)) items[it.material] = { ...programItemText(rep, it.material), by: 'program' }
  return {
    mode: 'fallback', headline: programHeadline(rep, rows), headlineBy: 'program', themes: rows, items,
    unexplained: unexplainedItems(rep), cautions: rep.cautions.slice(0, 5), problems: [], meta: { fallbackReason: why, fallbackCode: code },
  }
}

export async function explain(rep: ProductReport, opts: { useAi: boolean, userId: number | null, model?: string }): Promise<Answer> {
  if (!opts.useAi) return fallbackAnswer(rep, 'Answer without AI')
  const prompt = await loadPrompt()
  const payload = buildPayload(rep)
  const user = prompt.user.replace('{payload}', JSON.stringify(payload))
  let res
  try {
    res = await chatJson({ system: prompt.system, user, promptVersion: prompt.version, tag: `explain:${rep.product}:${rep.dates.asOf}`, userId: opts.userId, model: opts.model })
  }
  catch (e) {
    const err = e as LlmError
    return fallbackAnswer(rep, err.message ?? 'The AI service failed', err.code ?? 'failed')
  }
  const { answer, problems } = validate(res.text, payload, rep)
  const meta = { model: res.model, seconds: Math.round(res.seconds * 10) / 10, tokensIn: res.tokensIn, tokensOut: res.tokensOut, costUsd: Number(res.costUsd.toFixed(5)), promptVersion: prompt.version }
  if (!answer) return { ...fallbackAnswer(rep, problems[0] ?? 'The AI answer could not be used', 'invalid'), problems, meta: { ...meta, fallbackReason: problems[0] } }
  const groups = answer.themes.length ? answer.themes : programThemes(rep)
  const rows = themeRows(rep, groups)
  const items: Answer['items'] = {}
  for (const it of changed(rep)) {
    const a = answer.items[it.material]
    items[it.material] = a && a.explanation ? { ...a, by: 'ai' } : { ...programItemText(rep, it.material), by: 'program' }
  }
  return {
    mode: 'ai', headline: answer.headline ?? programHeadline(rep, rows), headlineBy: answer.headline ? 'ai' : 'program', themes: rows, items,
    unexplained: unexplainedItems(rep), cautions: [...answer.cautions, ...rep.cautions.slice(0, 3)].slice(0, 6), problems, meta,
  }
}

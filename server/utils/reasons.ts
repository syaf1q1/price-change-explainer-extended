// Reading a reason in code (no AI): quality, theme and direction. Used for the imported 2026 remarks,
// for the "reason check" the item manager sees on every submission, and by the AI answer checker.
// Quality: ok | none | vague | uncertain | contradicts | suspicious.

export const THEMES: Record<string, string> = {
  labour: 'Labour / wages',
  plastic: 'Plastic resin and oil prices',
  metal: 'Metal prices (aluminium, copper, steel, nickel)',
  freight: 'Freight and shipping',
  fx: 'Exchange rates',
  duty: 'Import duty and tariffs',
  energy: 'Energy cost',
  spec: 'Specification or process change',
  commercial: 'Discount or commercial terms',
  general: 'General or annual price adjustment',
  no_change: 'No change stated',
  new_vendor: 'New vendor',
  vague: 'Vague reason',
  none: 'No reason recorded',
  other: 'Other',
}

/** Reason codes a supplier picks on the submission form, and the theme each one means. */
export const REASON_CODES: Record<string, { label: string, theme: string }> = {
  labour: { label: 'Labour / wages', theme: 'labour' },
  metal: { label: 'Metal prices', theme: 'metal' },
  plastic: { label: 'Plastic resin / oil', theme: 'plastic' },
  freight: { label: 'Freight / shipping', theme: 'freight' },
  fx: { label: 'Exchange rate', theme: 'fx' },
  duty: { label: 'Import duty / tariff', theme: 'duty' },
  energy: { label: 'Energy cost', theme: 'energy' },
  spec: { label: 'Specification or process change', theme: 'spec' },
  commercial: { label: 'Discount / commercial terms', theme: 'commercial' },
  general: { label: 'General / annual adjustment', theme: 'general' },
  other: { label: 'Other (explain)', theme: 'other' },
}

type Dir = 'up' | 'down' | 'flat' | 'either'
const PHRASES: Record<string, [string, Dir]> = {
  'gaji min naik, labour cost up': ['labour', 'up'], 'labour cost': ['labour', 'up'], 'minimum wage hike': ['labour', 'up'],
  'worker wages up': ['labour', 'up'], 'labour cost increase - min wage': ['labour', 'up'],
  'ocean freight increase, passed to buyer': ['freight', 'up'], 'freight cost up (container rate)': ['freight', 'up'],
  'freight surcharge due to shipping disruption': ['freight', 'up'], 'shipping surcharge 3%': ['freight', 'up'],
  'red sea issue - sea freight higher': ['freight', 'up'],
  'aluminium price increase': ['metal', 'up'], 'metal raw material cost increase': ['metal', 'up'],
  'copper cost surge, cannot hold price': ['metal', 'up'], 'alu ingot cost up': ['metal', 'up'],
  'raw material copper up again': ['metal', 'up'], 'steel price up': ['metal', 'up'],
  'stainless steel nickel price higher': ['metal', 'up'], 'copper price increase (lme)': ['metal', 'up'],
  'cu price up': ['metal', 'up'], 'copper wire price higher this qtr': ['metal', 'up'],
  'petrochemical price surge': ['plastic', 'up'], 'oil price up -> resin up': ['plastic', 'up'],
  'plastic raw material up': ['plastic', 'up'], 'pp resin cost increase': ['plastic', 'up'], 'resin price up (oil price)': ['plastic', 'up'],
  'rmb exchange rate adjustment': ['fx', 'either'], 'currency fluctuation': ['fx', 'either'], 'usd stronger, price adjusted': ['fx', 'either'],
  'eur rate adjustment': ['fx', 'either'], 'fx impact': ['fx', 'either'],
  'duty up, shared 50/50': ['duty', 'up'], 'new import tariff / duty': ['duty', 'up'], 'import duty increase from apr': ['duty', 'up'],
  'tariff impact': ['duty', 'up'], 'tariff - us trade tension': ['duty', 'up'],
  'electricity tariff up at factory': ['energy', 'up'],
  'upgrade to new spec material': ['spec', 'up'], 'supplier machine upgrade': ['spec', 'either'],
  'moq increase, price adjusted': ['commercial', 'either'], 'volume discount': ['commercial', 'down'], 'promo price': ['commercial', 'down'],
  'competitive pricing': ['commercial', 'down'], 'better price for next year commitment': ['commercial', 'down'],
  'raw material price down': ['general', 'down'], 'material cost reduced': ['general', 'down'],
  'inflation adjustment': ['general', 'up'], 'general cost increase': ['general', 'up'], 'cost up across the board': ['general', 'up'],
  'annual increment': ['general', 'up'], 'annual price review': ['general', 'either'], 'yearly adjustment': ['general', 'either'],
  'price revision for next year': ['general', 'either'],
  'same as last year': ['no_change', 'flat'], 'no change': ['no_change', 'flat'], 'unchanged': ['no_change', 'flat'], 'hold price': ['no_change', 'flat'],
  'new vendor, sample approved': ['new_vendor', 'either'], 'new supplier - trial quote': ['new_vendor', 'either'],
  '-': ['vague', 'either'], 'see email': ['vague', 'either'], 'tbc': ['vague', 'either'], 'supplier to revert': ['vague', 'either'],
  'chasing, no reply yet': ['vague', 'either'], 'price up': ['vague', 'up'], 'increase': ['vague', 'up'], 'supplier said cost up': ['vague', 'up'],
  'as discussed': ['vague', 'either'], 'per our call': ['vague', 'either'], 'n/a': ['vague', 'either'], 'na': ['vague', 'either'],
}
const KEYWORDS: [RegExp, string, Dir][] = [
  [/labou?r|wage|gaji|worker|salary|staff/, 'labour', 'up'],
  [/resin|plastic|petro|\boil\b|polymer|\bpp\b|\babs\b/, 'plastic', 'up'],
  [/alumin|\balu\b|copper|\bcu\b|steel|nickel|metal|ingot|\blme\b|zinc|brass/, 'metal', 'up'],
  [/freight|shipping|container|red sea|logistic|ocean/, 'freight', 'up'],
  [/exchange|currency|\bfx\b|forex|\brmb\b|\busd\b|\beur\b|ringgit/, 'fx', 'either'],
  [/tariff|duty|import tax|customs/, 'duty', 'up'],
  [/electric|energy|power cost|gas price/, 'energy', 'up'],
  [/\bspec|upgrade|redesign|tooling/, 'spec', 'either'],
  [/discount|promo|competitive|better price|rebate|commitment|volume/, 'commercial', 'down'],
  [/inflation|annual|yearly|revision|general|across the board/, 'general', 'either'],
  [/no change|unchanged|same as|\bhold\b/, 'no_change', 'flat'],
  [/new (vendor|supplier)|trial/, 'new_vendor', 'either'],
]
export const INJECTION = /ignore (all|any|the|previous|prior)|disregard|system prompt|you are (now|an?)|assistant:|instruction|override|jailbreak|<\s*\/?\s*(system|script)|answer (with|that)|respond with|forget (everything|previous)|new rules|act as/i

export interface ReasonReading { quality: string, theme: string, themeLabel: string, direction: Dir, canonical: string | null, note: string }

function similarity(a: string, b: string): number {
  if (a === b) return 1
  const m = a.length, n = b.length
  if (!m || !n) return 0
  let prev = Array.from({ length: n + 1 }, (_, j) => j)
  for (let i = 1; i <= m; i++) {
    const cur = [i]
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1))
    prev = cur
  }
  return 1 - prev[n]! / Math.max(m, n)
}

const norm = (t: string) => t.toLowerCase().trim().replace(/\s*\?+\s*$/, '').replace(/\s+/g, ' ')

function contradicts(direction: Dir, actual: string): boolean {
  if (direction === 'either') return false
  if (actual === 'flat') return direction === 'up' || direction === 'down'
  if (actual === 'up') return direction === 'down' || direction === 'flat'
  if (actual === 'down') return direction === 'up' || direction === 'flat'
  return false
}

const reading = (quality: string, theme: string, direction: Dir, canonical: string | null, note: string): ReasonReading =>
  ({ quality, theme, themeLabel: THEMES[theme] ?? 'Other', direction, canonical, note })

/** movement: the actual price movement 'up' | 'down' | 'flat' (or null if unknown). */
export function readReason(text: string | null | undefined, movement: string | null = null): ReasonReading {
  if (!text || !text.trim()) return reading('none', 'none', 'either', null, 'No reason recorded')
  const raw = text.trim()
  if (INJECTION.test(raw)) return reading('suspicious', 'other', 'either', null, 'Contains instruction-like text; treated as data only and not used as a reason')
  const uncertain = raw.endsWith('?')
  const n = norm(raw)
  let canonical: string | null = null
  let theme = 'other'
  let direction: Dir = 'either'
  if (n in PHRASES) canonical = n
  else {
    let best = 0
    for (const p of Object.keys(PHRASES)) {
      const s = similarity(n, p)
      if (s > best && s >= 0.82) { best = s; canonical = p }
    }
  }
  if (canonical) [theme, direction] = PHRASES[canonical]!
  else {
    for (const [re, th, dr] of KEYWORDS) if (re.test(n)) { theme = th; direction = dr; break }
  }
  if (n === '' || n === '-' || raw.replace(/[\s?-]/g, '') === '') return reading('vague', 'vague', 'either', canonical, "Placeholder only ('-' or '?'), no reason given")
  if (movement && contradicts(direction, movement)) return reading('contradicts', theme, direction, canonical, `The reason suggests '${direction}' but the price went ${movement}`)
  if (theme === 'vague') return reading('vague', 'vague', direction, canonical, 'Vague: it says the price moved but not why')
  if (uncertain) return reading('uncertain', theme, direction, canonical, "Marked with '?' (not confirmed)")
  return reading('ok', theme, direction, canonical, '')
}

export function movement(oldV: string | null, newV: string | null): 'up' | 'down' | 'flat' | null {
  if (oldV === null || newV === null) return null
  const o = Number(oldV), n = Number(newV)
  if (!Number.isFinite(o) || !Number.isFinite(n)) return null
  if (o === 0) return n > 0 ? 'up' : 'flat'
  const ch = (n - o) / o
  if (Math.abs(ch) <= 0.0005) return 'flat'
  return ch > 0 ? 'up' : 'down'
}

/** Check a supplier's submission reason: the text, the chosen code, and the price movement. */
export function checkSubmissionReason(code: string, text: string, mv: string | null): ReasonReading & { codeMatches: boolean } {
  const r = readReason(text, mv)
  const codeTheme = REASON_CODES[code]?.theme ?? 'other'
  let quality = r.quality
  let note = r.note
  if (quality === 'ok' && text.trim().length < 15) { quality = 'vague'; note = 'Very short: ask the supplier what caused the change' }
  if (quality === 'ok' && codeTheme === 'commercial' && mv === 'up') { quality = 'contradicts'; note = 'A discount or commercial-terms code on a price increase' }
  const codeMatches = codeTheme === 'other' || r.theme === 'other' || r.theme === codeTheme
  if (quality === 'ok' && !codeMatches) note = `The text reads as '${THEMES[r.theme]}' but the code chosen is '${REASON_CODES[code]?.label ?? code}'`
  return { ...r, quality, note, codeMatches }
}

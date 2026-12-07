// The AI answer is checked by the program before anyone sees it (PR-12, PR-13). A stand-in model is used,
// so these tests need no key and cost nothing.
import { describe, it, expect, beforeAll, afterEach } from 'vitest'
import { mkdtempSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'pcx-explain-'))
process.env.DATA_DIR = dir
process.env.RUN_LOG_DIR = join(dir, 'logs')
process.env.LLM_API_KEY = ''

const { getDb, closeDb } = await import('../../server/utils/db')
const { runImport } = await import('../../server/legacy/import')
const { loadLegacy, invalidateLegacy } = await import('../../server/utils/costing')
const { compareProduct } = await import('../../server/utils/compare')
const { explain, buildPayload } = await import('../../server/utils/explain')
const { setTransport } = await import('../../server/utils/llm')
const { resetLimits } = await import('../../server/utils/ratelimit')
type Rep = NonNullable<ReturnType<typeof compareProduct>>

let rep: Rep
let usable: { id: string, material: string }[]
let unusable: string[]
beforeAll(async () => {
  const db = getDb()
  invalidateLegacy()
  expect((await runImport(db, resolve('sample_data/exports'), resolve('sample_data/company_files'), { sample: true })).ok).toBe(true)
  const L = loadLegacy(db)!
  rep = compareProduct(L, '200001', L.costingDate, [], new Map())!
  const p = buildPayload(rep)
  const reasons = p.reasons as Record<string, { material: string, quality: string, contribution_myr: string }>
  usable = Object.entries(reasons).filter(([, r]) => ['ok', 'uncertain'].includes(r.quality) && Number(r.contribution_myr) !== 0).map(([id, r]) => ({ id, material: r.material }))
  unusable = Object.entries(reasons).filter(([, r]) => !['ok', 'uncertain'].includes(r.quality)).map(([id]) => id)
  expect(usable.length).toBeGreaterThan(2)
})
afterEach(() => { setTransport(null); resetLimits(); delete process.env.LLM_DAILY_COST_CAP_USD })

const reply = (obj: unknown) => setTransport(async () => ({ text: JSON.stringify(obj), tokensIn: 1000, tokensOut: 200 }))

describe('AI answer checks', () => {
  it('keeps a correct answer and its citations', async () => {
    const a = usable[0]!
    reply({ headline: `Rice cooker cost rose by MYR ${rep.deltas.total}.`, themes: [{ theme: 'Metal', reason_ids: [a.id], summary: 'Metal prices rose.' }],
      items: [{ material: a.material, explanation: 'Supplier raised the price.', reason_ids: [a.id] }], unexplained: [], cautions: [] })
    const ans = await explain(rep, { useAi: true, userId: 1 })
    expect(ans.mode).toBe('ai')
    expect(ans.headlineBy).toBe('ai')
    expect(ans.problems).toEqual([])
    expect(ans.items[a.material]!.reasonIds).toEqual([a.id])
  })

  it('removes invented ids, ids of another item, unusable reasons and invented numbers', async () => {
    const a = usable[0]!
    const other = usable.find(u => u.material !== a.material)!
    reply({
      headline: 'Cost rose by MYR 99.99 because of everything.',
      themes: [{ theme: 'Made up', reason_ids: ['R999', ...unusable.slice(0, 1)], summary: '' }],
      items: [{ material: a.material, explanation: 'Up by 42.42 MYR.', reason_ids: [other.id, a.id] }, { material: '999999', explanation: 'x', reason_ids: [] }],
      unexplained: [], cautions: ['Up 77.7% overall'],
    })
    const ans = await explain(rep, { useAi: true, userId: 1 })
    expect(ans.mode).toBe('ai')
    expect(ans.headlineBy).toBe('program')
    const p = ans.problems.join('\n')
    expect(p).toMatch(/R999, which does not exist/)
    if (unusable.length) expect(p).toMatch(/reason, as a reason; removed/)
    expect(p).toMatch(/belongs to another item/)
    expect(p).toMatch(/number not in the data/)
    expect(p).toMatch(/999999, which is not a changed item/)
    // the AI text had an invented number, so the program's own text (with its own citations) is shown
    expect(ans.items[a.material]!.by).toBe('program')
    expect(ans.items[a.material]!.reasonIds).not.toContain(other.id)
    expect(ans.items[a.material]!.explanation).not.toContain('42.42')
    expect(ans.cautions.join(' ')).not.toContain('77.7')
  })

  it('rejects quotes that no supplier wrote for the item, keeps real ones', async () => {
    const a = usable[0]!
    reply({ headline: '', themes: [], items: [{ material: a.material, explanation: 'The supplier said "the factory burned down".', reason_ids: [a.id] }], unexplained: [], cautions: [] })
    const ans = await explain(rep, { useAi: true, userId: 1 })
    expect(ans.problems.join(' ')).toMatch(/quoted words no supplier wrote for this item/)
    const real = Object.values(rep.reasons).find(r => r.material === a.material && (r.text ?? '').length > 6)!
    reply({ headline: '', themes: [], items: [{ material: a.material, explanation: `One remark only said '${real.text}'.`, reason_ids: [a.id] }], unexplained: [], cautions: [] })
    const ok = await explain(rep, { useAi: true, userId: 1 })
    expect(ok.problems.join(' ')).not.toMatch(/quoted words/)
  })

  it('falls back to the program answer on bad JSON, timeout, or the daily cap', async () => {
    setTransport(async () => ({ text: 'not json', tokensIn: 10, tokensOut: 10 }))
    expect((await explain(rep, { useAi: true, userId: 1 })).mode).toBe('fallback')

    setTransport(async () => { const e = new Error('Request was aborted'); e.name = 'AbortError'; throw e })
    const t = await explain(rep, { useAi: true, userId: 1 })
    expect(t.mode).toBe('fallback')
    expect(t.meta.fallbackCode).toBe('timeout')

    process.env.LLM_DAILY_COST_CAP_USD = '0'
    reply({ headline: 'x' })
    const c = await explain(rep, { useAi: true, userId: 1 })
    expect(c.meta.fallbackCode).toBe('cost_cap')
  })

  it('limits each user to a number of AI calls per hour', async () => {
    process.env.LLM_USER_CALLS_PER_HOUR = '2'
    reply({ headline: '', themes: [], items: [], unexplained: [], cautions: [] })
    await explain(rep, { useAi: true, userId: 7 })
    await explain(rep, { useAi: true, userId: 7 })
    const third = await explain(rep, { useAi: true, userId: 7 })
    expect(third.meta.fallbackCode).toBe('rate_limited')
    delete process.env.LLM_USER_CALLS_PER_HOUR
  })

  it('writes every call to the run log with the prompt version and never the key', async () => {
    process.env.LLM_API_KEY = ['sk', 'test-should-never-appear-0000000000'].join('-') // built at run time so the repository secret scan stays clean
    reply({ headline: '', themes: [], items: [], unexplained: [], cautions: [] })
    await explain(rep, { useAi: true, userId: 1 })
    const log = join(dir, 'logs', 'run_log.jsonl')
    expect(existsSync(log)).toBe(true)
    const text = readFileSync(log, 'utf8')
    const last = JSON.parse(text.trim().split('\n').at(-1)!)
    expect(last.prompt_version).toMatch(/^explain-ext-v/)
    expect(last.input.product).toBe('200001')
    expect(text).not.toContain('test-should-never-appear')
    process.env.LLM_API_KEY = ''
    closeDb()
  })
})

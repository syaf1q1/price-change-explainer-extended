<script setup lang="ts">
// One product: the program's two-stage comparison with sources, and the AI answer (checked by the program).
definePageMeta({ roles: ['procurement', 'item_manager', 'admin'] })
interface Src { file: string, sheet: string, row: number }
interface Reason { id: string, kind: string, material: string, supplier: string, effective: string | null, text: string | null, priceBefore: string | null, priceAfter: string | null, currency: string | null, per: number, changePct: string | null, reading: { quality: string, themeLabel: string, note: string }, contribution: string, source: Src | null, submission?: { id: number, submittedAt: string, decidedAt: string | null, effective: string } }
interface Driver { kind: string, supplier?: string, contribution: string, fxEffect?: string, oldPrice?: string | null, newPrice?: string | null, currency?: string, priceChangePct?: string | null, reasonIds: string[], conflict?: string | null, note?: string, unexplained?: string }
interface Item { itemNo: string, material: string, description: string, qty: string, uom: string, oldExt: string, sapExt: string, recostExt: string, deltaYear: string, deltaSubmissions: string, status: string, driversYear: Driver[], driversSubmissions: Driver[], sources: { old: Src | null, sap: Src } }
interface Report { product: string, description: string, dates: { old: string | null, sap: string, asOf: string }, totals: { old: string | null, sap: string, recost: string }, deltas: { year: string | null, yearPct: string | null, submissions: string, submissionsPct: string | null, total: string | null, totalPct: string | null }, reproduction: { lines: number, matched: number }, hasOldBom: boolean, oldFile: string | null, items: Item[], reasons: Record<string, Reason>, cautions: string[] }
interface Answer { mode: 'ai' | 'fallback', headline: string, headlineBy: string, themes: { theme: string, summary: string, reasonIds: string[], contribution: string, source: string }[], items: Record<string, { explanation: string, reasonIds: string[], by: string }>, unexplained: { material: string, description: string, amount: string }[], cautions: string[], problems: string[], meta: { model?: string, seconds?: number, costUsd?: number, promptVersion?: string, fallbackReason?: string }, cached: boolean, keyRejected?: boolean }

const route = useRoute()
const id = String(route.params.id)
const asOf = ref(typeof route.query.asOf === 'string' ? route.query.asOf : '')
const rep = ref<Report | null>(null)
const pending = ref<{ id: number, material: string, vendor_name: string, price: string, currency: string, effective_date: string }[]>([])
const error = ref('')
const answer = ref<Answer | null>(null)
const aiError = ref('')
const asking = ref(false)
const elapsed = ref(0)
useHead({ title: () => `Product ${id}` })
function picture(desc: string): string {
  const d = desc.toUpperCase()
  return d.includes('KETTLE') ? 'kettle' : d.includes('FAN') ? 'fan' : d.includes('TOASTER') ? 'toaster' : d.includes('COOKER') ? 'cooker' : 'box'
}

async function load() {
  error.value = ''; answer.value = null
  try {
    const r = await api<{ report: Report, pending: typeof pending.value }>(`/api/products/${id}`, { query: asOf.value ? { asOf: asOf.value } : {} })
    rep.value = r.report; pending.value = r.pending
    if (!asOf.value) asOf.value = r.report.dates.asOf
  }
  catch (e) { error.value = errMessage(e) }
}
onMounted(load)

async function ask(fresh = false) {
  aiError.value = ''; asking.value = true; elapsed.value = 0
  const t = setInterval(() => elapsed.value++, 1000)
  try { answer.value = await api<Answer>(`/api/products/${id}/explain`, { method: 'POST', body: { asOf: asOf.value || undefined, fresh }, timeout: 60_000 }) }
  catch (e) { aiError.value = errMessage(e) }
  finally { clearInterval(t); asking.value = false }
}
const src = (s: Src | null) => (s ? `${s.file} / ${s.sheet} / row ${s.row}` : '')
const reasonList = computed(() => Object.values(rep.value?.reasons ?? {}).filter(r => Number(r.contribution) !== 0 || r.kind === 'submission'))
const qualityClass = (q: string) => (q === 'ok' ? 'ok' : q === 'uncertain' ? 'warn' : 'bad')
const changed = computed(() => rep.value?.items.filter(i => Number(i.deltaYear) !== 0 || Number(i.deltaSubmissions) !== 0) ?? [])
const unchanged = computed(() => (rep.value?.items.length ?? 0) - changed.value.length)
function driverText(d: Driver): string {
  if (d.kind === 'supplier') return `${d.supplier}: ${d.oldPrice ?? '–'} → ${d.newPrice ?? '–'} ${d.currency ?? ''}${d.priceChangePct ? ` (${pctText(d.priceChangePct)})` : ''}${d.fxEffect && Number(d.fxEffect) !== 0 ? `, exchange rate ${signed(d.fxEffect)} MYR` : ''}`
  if (d.kind === 'supplier_mix') return d.note ?? 'Change in the list of suppliers'
  if (d.kind === 'quantity') return d.note ?? 'Quantity per product changed'
  if (d.kind === 'component_added') return 'Component added'
  if (d.kind === 'component_removed') return 'Component removed'
  return d.note ?? d.unexplained ?? 'Not explained by the data'
}
</script>

<template>
  <div>
    <PageHeader :title="rep ? `${rep.product} · ${rep.description}` : `Product ${id}`" :crumb="id" :icon="picture(rep?.description ?? '')" :trail="[{ to: { path: '/products', query: { asOf } }, label: 'Product costs' }]" subtitle="Last year, SAP today and re-costed with approved prices, with every reason traced to its source." />
    <p v-if="error" class="msg bad" role="alert">{{ error }}</p>
    <template v-if="rep">
      <div class="card row" style="align-items:center">
        <div class="field" style="margin:0"><label for="asof"><AppIcon name="calendar" :size="18" style="margin-right:.4rem" />Cost as of</label><input id="asof" v-model="asOf" type="date" @change="load"></div>
        <p class="note" style="flex:1"><AppIcon name="info" :size="20" />Last year's sheet {{ rep.dates.old ?? 'none' }} · SAP costing {{ rep.dates.sap }} · approved prices up to {{ rep.dates.asOf }}</p>
      </div>
      <div class="grid">
        <div class="card"><div class="small muted">Last year</div><div class="stat">{{ rep.hasOldBom ? fmt(rep.totals.old) : 'no old sheet' }}</div><div class="small muted">{{ rep.oldFile }}</div></div>
        <div class="card"><div class="small muted">SAP today</div><div class="stat">{{ fmt(rep.totals.sap) }}</div><div class="small" :class="cls(rep.deltas.year)">{{ signed(rep.deltas.year) }} ({{ pctText(rep.deltas.yearPct) }}) from price lists</div></div>
        <div class="card"><div class="small muted">With approved prices</div><div class="stat">{{ fmt(rep.totals.recost) }}</div><div class="small" :class="cls(rep.deltas.submissions)">{{ signed(rep.deltas.submissions) }} ({{ pctText(rep.deltas.submissionsPct) }}) from submissions</div></div>
        <div class="card"><div class="small muted">Total change</div><div class="stat" :class="cls(rep.deltas.total)">{{ signed(rep.deltas.total) }}</div><div class="small">{{ pctText(rep.deltas.totalPct) }} · MYR per product</div></div>
      </div>
      <p v-for="c in rep.cautions" :key="c" class="msg warn small">{{ c }}</p>
      <p v-if="pending.length" class="msg info small">{{ pending.length }} price submission(s) for this product's items are waiting for approval and are not included: <template v-for="p in pending" :key="p.id">#{{ p.id }} {{ p.material }} ({{ p.vendor_name }}, {{ p.price }} {{ p.currency }} from {{ p.effective_date }}) </template></p>

      <section class="card" aria-labelledby="ai-h" aria-live="polite">
        <div class="row" style="justify-content:space-between">
          <h2 id="ai-h" style="margin:0;display:flex;align-items:center;gap:.5rem"><AppIcon name="spark" :size="22" style="color:var(--brand)" />Explanation</h2>
          <div class="row">
            <button type="button" :disabled="asking" @click="ask(false)">{{ asking ? `Asking the AI… ${elapsed}s` : answer ? 'Ask again' : 'Explain this change' }}</button>
            <button v-if="answer?.cached" type="button" class="secondary" :disabled="asking" @click="ask(true)">Fresh answer</button>
          </div>
        </div>
        <div v-if="asking" class="progress" style="margin-top:.6rem" role="progressbar" :aria-valuenow="Math.min(elapsed, 25)" aria-valuemin="0" aria-valuemax="25"><div :style="{ width: `${Math.min(100, elapsed * 4)}%` }" /></div>
        <p v-if="asking" class="small muted">Usually 5–20 seconds. After 25 seconds the program's own answer is shown.</p>
        <p v-if="aiError" class="msg bad" role="alert">{{ aiError }}</p>
        <template v-if="answer && !asking">
          <p v-if="answer.mode === 'fallback'" class="msg warn small">The AI answer is not available ({{ answer.meta.fallbackReason }}). This is the program's own answer from the same numbers and reasons.<template v-if="answer.keyRejected"> The administrator must update the AI key.</template></p>
          <p style="font-size:1.05rem"><strong>{{ answer.headline }}</strong></p>
          <h3 v-if="answer.themes.length">Main reasons</h3>
          <ul>
            <li v-for="t in answer.themes" :key="t.theme"><strong>{{ t.theme }}</strong> <span :class="cls(t.contribution)">{{ signed(t.contribution) }} MYR</span> <span class="small muted">({{ t.source }})</span><template v-if="t.summary">: {{ t.summary }}</template> <ReasonChips :ids="t.reasonIds" :reasons="rep.reasons" /></li>
          </ul>
          <template v-if="answer.unexplained.length">
            <h3>Changes with no reason recorded</h3>
            <ul><li v-for="u in answer.unexplained" :key="u.material">{{ u.material }} {{ u.description }}: <span :class="cls(u.amount)">{{ signed(u.amount) }} MYR</span></li></ul>
          </template>
          <template v-if="answer.cautions.length">
            <h3>Check before you send</h3>
            <ul><li v-for="c in answer.cautions" :key="c">{{ c }}</li></ul>
          </template>
          <p v-if="answer.problems.length" class="small muted">The program removed {{ answer.problems.length }} unsupported statement(s) from the AI answer.</p>
          <p class="small muted">{{ answer.mode === 'ai' ? `AI: ${answer.meta.model}, ${answer.meta.seconds?.toFixed(1)} s, US$${answer.meta.costUsd?.toFixed(4)}${answer.cached ? ', saved answer' : ''}` : 'Program answer' }} · prompt {{ answer.meta.promptVersion }}. Numbers come from the program, not the AI.</p>
        </template>
      </section>

      <h2>Items that changed ({{ changed.length }})<span v-if="unchanged" class="muted small" style="font-weight:400"> · {{ unchanged }} unchanged</span></h2>
      <div class="table-wrap">
        <table>
          <caption class="sr-only">Cost change per component, MYR per product</caption>
          <thead><tr><th>Item</th><th class="num">Last year</th><th class="num">SAP</th><th class="num">With approved</th><th class="num">Change</th><th>Why</th></tr></thead>
          <tbody>
            <tr v-for="i in changed" :key="i.itemNo + i.material">
              <td>{{ i.material }}<br><span class="small muted">{{ i.description }} · {{ i.qty }} {{ i.uom }}</span></td>
              <td class="num">{{ fmt(i.oldExt) }}</td><td class="num">{{ fmt(i.sapExt) }}</td><td class="num">{{ fmt(i.recostExt) }}</td>
              <td class="num"><span :class="cls(i.deltaYear)">{{ signed(i.deltaYear) }}</span><br><span v-if="Number(i.deltaSubmissions)" :class="cls(i.deltaSubmissions)" class="small">{{ signed(i.deltaSubmissions) }} subm.</span></td>
              <td class="small">
                <p v-if="answer?.items[i.material]" style="margin:0 0 .3rem">{{ answer.items[i.material]?.explanation }} <ReasonChips :ids="answer.items[i.material]?.reasonIds ?? []" :reasons="rep.reasons" /></p>
                <details>
                  <summary>Details</summary>
                  <ul style="padding-left:1rem;margin:.3rem 0">
                    <li v-for="(d, k) in i.driversYear" :key="'y' + k">{{ driverText(d) }}: <span :class="cls(d.contribution)">{{ signed(d.contribution) }}</span> <ReasonChips :ids="d.reasonIds" :reasons="rep.reasons" /><span v-if="d.conflict" class="up"> {{ d.conflict }}</span></li>
                    <li v-for="(d, k) in i.driversSubmissions" :key="'s' + k">Submission · {{ driverText(d) }}: <span :class="cls(d.contribution)">{{ signed(d.contribution) }}</span> <ReasonChips :ids="d.reasonIds" :reasons="rep.reasons" /></li>
                  </ul>
                  <span class="muted">SAP: {{ src(i.sources.sap) }}<template v-if="i.sources.old"><br>Last year: {{ src(i.sources.old) }}</template></span>
                </details>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <h2>Reasons and where they come from</h2>
      <div class="table-wrap">
        <table>
          <caption class="sr-only">Every supplier reason with its source</caption>
          <thead><tr><th>Id</th><th>Item / supplier</th><th>Reason as written</th><th>Check</th><th class="num">Effect</th><th>Source</th></tr></thead>
          <tbody>
            <tr v-for="r in reasonList" :key="r.id">
              <td><span class="chip">{{ r.id }}</span></td>
              <td class="small">{{ r.material }}<br>{{ r.supplier }}</td>
              <td class="small">{{ r.text || '(blank)' }}<br><span class="muted">{{ r.priceBefore }} → {{ r.priceAfter }} {{ r.currency }}</span></td>
              <td class="small"><span :class="['badge', qualityClass(r.reading.quality)]">{{ r.reading.quality }}</span><br>{{ r.reading.themeLabel }}<template v-if="r.reading.note"><br><span class="muted">{{ r.reading.note }}</span></template></td>
              <td class="num" :class="cls(r.contribution)">{{ signed(r.contribution) }}</td>
              <td class="small">{{ r.source ? src(r.source) : r.submission ? `Submission #${r.submission.id}, effective ${r.submission.effective}, approved ${when(r.submission.decidedAt)}` : '' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
    <p v-else-if="!error" class="muted">Loading…</p>
  </div>
</template>

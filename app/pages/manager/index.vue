<script setup lang="ts">
// Item manager (PR-8): review, approve or reject; flagged submissions on top; export approved prices for SAP.
definePageMeta({ roles: ['item_manager'] })
useHead({ title: 'Approvals' })
interface Sub {
  id: number, vendor: string, vendor_name: string, material: string, description: string, price: string, currency: string, per: number, effective_date: string,
  reason_code: string, reason: string, status: string, previous_price: string | null, previous_currency: string | null, previous_per: number | null, previous_source: string | null,
  change_pct: string | null, flagged: number, flag_note: string | null, reason_check: { quality: string, theme: string, note: string, codeMatches: boolean } | null,
  submitted_by_name: string, submitted_at: string, decided_by_name: string | null, decided_at: string | null, decision_note: string | null, sap_exported_at: string | null,
  vendor_unknown: number, material_unknown: number
}
const STATUSES = ['pending', 'approved', 'rejected', 'withdrawn', 'all'] as const
const status = ref<typeof STATUSES[number]>('pending')
const subs = ref<Sub[]>([])
const counts = ref<Record<string, number>>({})
const notes = reactive<Record<number, string>>({})
const errors = reactive<Record<number, string>>({})
const busy = ref<number | null>(null)
const msg = ref<{ kind: string, text: string } | null>(null)

async function load() {
  const r = await api<{ submissions: Sub[], counts: { status: string, n: number }[] }>('/api/manager/submissions', { query: { status: status.value } })
  subs.value = r.submissions
  counts.value = Object.fromEntries(r.counts.map(c => [c.status, c.n]))
}
onMounted(load)
watch(status, load)

async function decide(s: Sub, decision: 'approve' | 'reject') {
  errors[s.id] = ''
  if (decision === 'reject' && (notes[s.id] ?? '').trim().length < 5) { errors[s.id] = 'Write a short note for the supplier (why it is rejected)'; return }
  busy.value = s.id
  try {
    await api(`/api/manager/submissions/${s.id}/decision`, { method: 'POST', body: { decision, note: notes[s.id] ?? '' } })
    msg.value = { kind: 'ok', text: `Submission #${s.id} ${decision === 'approve' ? 'approved' : 'rejected'}. The supplier is told.` }
    await load()
  }
  catch (e) { errors[s.id] = errMessage(e) }
  finally { busy.value = null }
}

async function exportSap(all: boolean) {
  msg.value = null
  try {
    const res = await fetch(`/api/manager/sap-export${all ? '?all=1' : ''}`, { method: 'POST', headers: { 'x-requested-with': 'pcx' }, credentials: 'same-origin' })
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).statusMessage || 'Export failed')
    const n = Number(res.headers.get('x-row-count') ?? 0)
    if (!n) { msg.value = { kind: 'info', text: 'There are no approved prices to export yet.' }; return }
    const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? 'sap-prices.csv'
    const url = URL.createObjectURL(await res.blob())
    const a = Object.assign(document.createElement('a'), { href: url, download: name })
    a.click()
    URL.revokeObjectURL(url)
    msg.value = { kind: 'ok', text: `Downloaded ${name} with ${n} price(s). Enter them in SAP (transaction ME11/ME12).` }
    await load()
  }
  catch (e) { msg.value = { kind: 'bad', text: (e as Error).message } }
}
const qualityClass = (q?: string) => (q === 'ok' ? 'ok' : q === 'uncertain' ? 'warn' : 'bad')
</script>

<template>
  <div>
    <PageHeader title="Price approvals" crumb="Approvals" icon="check" subtitle="Check each supplier's new price and reason, then approve or reject it." />
    <div class="row" style="justify-content:space-between;margin-bottom:.8rem">
      <div class="tabs" role="group" aria-label="Show submissions">
        <button v-for="s in STATUSES" :key="s" type="button" :aria-pressed="status === s" @click="status = s">
          {{ s }}<template v-if="s !== 'all'"> ({{ counts[s] ?? 0 }})</template>
        </button>
      </div>
      <div class="row">
        <button type="button" @click="exportSap(false)">Export new approved prices for SAP</button>
        <button type="button" class="secondary" @click="exportSap(true)">Export all approved</button>
      </div>
    </div>
    <p v-if="msg" :class="['msg', msg.kind]" role="status">{{ msg.text }}</p>
    <p v-if="!subs.length" class="muted">Nothing here.</p>

    <article v-for="s in subs" :key="s.id" class="card" :aria-labelledby="`h${s.id}`">
      <div class="row" style="justify-content:space-between;align-items:flex-start">
        <h2 :id="`h${s.id}`" style="margin:0;font-size:1.1rem">#{{ s.id }} · {{ s.material }} {{ s.description }}</h2>
        <span><span v-if="s.flagged" class="badge warn" style="margin-right:.3rem">Flagged</span><span :class="['badge', s.status]">{{ s.status }}</span></span>
      </div>
      <p class="small muted" style="margin:.2rem 0 .6rem">{{ s.vendor_name }} ({{ s.vendor }}) · submitted by {{ s.submitted_by_name }} on {{ when(s.submitted_at) }}</p>
      <div class="grid">
        <div><div class="small muted">Current price</div><div>{{ s.previous_price ? `${s.previous_price} ${s.previous_currency} / ${s.previous_per}` : 'none' }}</div><div class="small muted">{{ s.previous_source }}</div></div>
        <div><div class="small muted">New price</div><div class="stat">{{ s.price }} {{ s.currency }} <span class="small muted">/ {{ s.per }}</span></div></div>
        <div><div class="small muted">Change (MYR per unit)</div><div class="stat" :class="cls(s.change_pct)">{{ pctText(s.change_pct) }}</div></div>
        <div><div class="small muted">Effective from</div><div class="stat">{{ s.effective_date }}</div></div>
      </div>
      <p style="margin:.8rem 0 .2rem"><strong>Reason:</strong> {{ s.reason }}</p>
      <p v-if="s.reason_check" class="small" style="margin:0">
        Reason check: <span :class="['badge', qualityClass(s.reason_check.quality)]">{{ s.reason_check.quality }}</span> reads as <em>{{ s.reason_check.theme }}</em><template v-if="s.reason_check.note">. {{ s.reason_check.note }}</template>
      </p>
      <p v-if="s.flag_note" class="msg warn small">{{ s.flag_note }}</p>
      <p v-if="s.vendor_unknown || s.material_unknown" class="msg bad small">The {{ s.vendor_unknown ? 'supplier' : 'item' }} is not in the SAP master data.</p>
      <template v-if="s.status === 'pending'">
        <div class="field" style="margin-top:.6rem">
          <label :for="`n${s.id}`">Note to the supplier <span class="hint">(needed to reject)</span></label>
          <input :id="`n${s.id}`" v-model="notes[s.id]" maxlength="500">
        </div>
        <p v-if="errors[s.id]" class="msg bad" role="alert">{{ errors[s.id] }}</p>
        <div class="row">
          <button type="button" :disabled="busy === s.id" @click="decide(s, 'approve')">Approve</button>
          <button type="button" class="danger" :disabled="busy === s.id" @click="decide(s, 'reject')">Reject</button>
        </div>
      </template>
      <p v-else class="small muted" style="margin-top:.5rem">
        <template v-if="s.decided_at">{{ s.status === 'withdrawn' ? 'Withdrawn' : `Decided by ${s.decided_by_name}` }} on {{ when(s.decided_at) }}.</template>
        <template v-if="s.decision_note"> Note: {{ s.decision_note }}</template>
        <template v-if="s.sap_exported_at"> Exported for SAP on {{ when(s.sap_exported_at) }}.</template>
      </p>
    </article>
  </div>
</template>

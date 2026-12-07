<script setup lang="ts">
// Supplier portal (PR-7): only this supplier's items; submissions are kept, never overwritten.
definePageMeta({ roles: ['supplier'] })
useHead({ title: 'My prices' })
interface Item { material: string, description: string, latest: { price: string, currency: string, per: number, effective: string | null, source: string } | null }
interface Sub { id: number, material: string, description: string, price: string, currency: string, per: number, effective_date: string, reason_code: string, reason: string, status: string, submitted_at: string, decided_at: string | null, decision_note: string | null, previous_price: string | null, previous_currency: string | null, previous_per: number | null, change_pct: string | null }
const CURRENCIES = ['MYR', 'USD', 'EUR', 'CNY', 'SGD', 'JPY', 'THB', 'TWD', 'KRW', 'VND', 'GBP']
const data = ref<{ vendorName: string, today: string, items: Item[], reasonCodes: { code: string, label: string }[] } | null>(null)
const subs = ref<Sub[]>([])
const loadError = ref('')
const form = reactive({ material: '', price: '', currency: 'MYR', per: 1, effectiveDate: '', reasonCode: '', reason: '' })
let idempotencyKey = newKey()
const fields = ref<Record<string, string>>({})
const error = ref('')
const result = ref<{ id: number, duplicate: boolean, flagged?: string[] } | null>(null)
const busy = ref(false)

async function load() {
  try {
    data.value = await api('/api/supplier/items')
    subs.value = (await api<{ submissions: Sub[] }>('/api/supplier/submissions')).submissions
    if (!form.effectiveDate) form.effectiveDate = data.value!.today
  }
  catch (e) { loadError.value = errMessage(e) }
}
onMounted(load)
const chosen = computed(() => data.value?.items.find(i => i.material === form.material))
watch(chosen, (c) => { if (c?.latest) { form.currency = c.latest.currency; form.per = c.latest.per } })
const pendingFor = (m: string) => subs.value.some(s => s.material === m && s.status === 'pending')

async function submit() {
  error.value = ''; fields.value = {}; result.value = null
  busy.value = true
  try {
    result.value = await api('/api/supplier/submissions', { method: 'POST', body: { ...form, per: Number(form.per), idempotencyKey } })
    idempotencyKey = newKey()
    Object.assign(form, { material: '', price: '', reasonCode: '', reason: '' })
    await load()
  }
  catch (e) { error.value = errMessage(e); fields.value = errFields(e) }
  finally { busy.value = false }
}
async function withdraw(s: Sub) {
  if (!confirm(`Withdraw submission #${s.id} for ${s.description}?`)) return
  try { await api(`/api/supplier/submissions/${s.id}/withdraw`, { method: 'POST', body: {} }); await load() }
  catch (e) { alert(errMessage(e)) }
}
const codeLabel = (c: string) => data.value?.reasonCodes.find(r => r.code === c)?.label ?? c
</script>

<template>
  <div>
    <PageHeader title="My prices" icon="edit" :subtitle="data ? `${data.vendorName}: submit a new price with its reason and follow its approval.` : 'Submit a new price with its reason and follow its approval.'" />
    <p v-if="loadError" class="msg bad" role="alert">{{ loadError }}</p>
    <template v-if="data">
      <section class="card" aria-labelledby="new-h">
        <h2 id="new-h" style="margin-top:0">Submit a new price</h2>
        <p class="small muted">The item manager checks every new price before the company uses it. Say clearly why the price changes.</p>
        <form novalidate @submit.prevent="submit">
          <div class="row">
            <div class="field" style="flex:2">
              <label for="mat">Item</label>
              <select id="mat" v-model="form.material" :aria-invalid="!!fields.material">
                <option value="" disabled>Choose an item</option>
                <option v-for="i in data.items" :key="i.material" :value="i.material">{{ i.material }} · {{ i.description }}</option>
              </select>
              <p v-if="fields.material" class="err">{{ fields.material }}</p>
              <p v-if="chosen?.latest" class="small muted">Current: {{ chosen.latest.price }} {{ chosen.latest.currency }} per {{ chosen.latest.per }} ({{ chosen.latest.source }})</p>
              <p v-if="chosen && pendingFor(chosen.material)" class="small up">You already have a price waiting for approval for this item.</p>
            </div>
            <div class="field">
              <label for="eff">Effective from</label>
              <input id="eff" v-model="form.effectiveDate" type="date" :min="data.today" :aria-invalid="!!fields.effectiveDate">
              <p v-if="fields.effectiveDate" class="err">{{ fields.effectiveDate }}</p>
            </div>
          </div>
          <div class="row">
            <div class="field">
              <label for="price">New price</label>
              <input id="price" v-model.trim="form.price" inputmode="decimal" placeholder="12.50" :aria-invalid="!!fields.price" aria-describedby="price-err">
              <p v-if="fields.price" id="price-err" class="err">{{ fields.price }}</p>
            </div>
            <div class="field">
              <label for="cur">Currency</label>
              <select id="cur" v-model="form.currency"><option v-for="c in CURRENCIES" :key="c">{{ c }}</option></select>
            </div>
            <div class="field">
              <label for="per">Price per</label>
              <select id="per" v-model.number="form.per"><option :value="1">1 unit</option><option :value="100">100 units</option><option :value="1000">1000 units</option></select>
            </div>
          </div>
          <div class="field">
            <label for="code">Reason type</label>
            <select id="code" v-model="form.reasonCode" :aria-invalid="!!fields.reasonCode">
              <option value="" disabled>Choose the main reason</option>
              <option v-for="r in data.reasonCodes" :key="r.code" :value="r.code">{{ r.label }}</option>
            </select>
            <p v-if="fields.reasonCode" class="err">{{ fields.reasonCode }}</p>
          </div>
          <div class="field">
            <label for="reason">Reason <span class="hint">(what changed and why, e.g. "copper price up 8% since March (LME)")</span></label>
            <textarea id="reason" v-model="form.reason" maxlength="500" :aria-invalid="!!fields.reason" />
            <p v-if="fields.reason" class="err">{{ fields.reason }}</p>
          </div>
          <p v-if="error" class="msg bad" role="alert">{{ error }}</p>
          <div v-if="result" class="msg ok" role="status">
            <template v-if="result.duplicate">This submission was already received (#{{ result.id }}).</template>
            <template v-else>Submission #{{ result.id }} sent to the item manager.</template>
            <ul v-if="result.flagged?.length" class="small"><li v-for="f in result.flagged" :key="f">{{ f }}</li></ul>
          </div>
          <button type="submit" :disabled="busy">{{ busy ? 'Sending…' : 'Submit price' }}</button>
        </form>
      </section>

      <h2>My items</h2>
      <div class="table-wrap">
        <table>
          <caption class="sr-only">Items you supply and their current price</caption>
          <thead><tr><th>Item</th><th>Description</th><th class="num">Current price</th><th>Per</th><th>Source</th></tr></thead>
          <tbody>
            <tr v-for="i in data.items" :key="i.material">
              <td>{{ i.material }}</td><td>{{ i.description }}</td>
              <td class="num">{{ i.latest ? `${i.latest.price} ${i.latest.currency}` : '–' }}</td>
              <td>{{ i.latest?.per ?? '' }}</td><td class="small">{{ i.latest?.source ?? 'no price yet' }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <h2>My submissions</h2>
      <p v-if="!subs.length" class="muted">No submissions yet.</p>
      <div v-else class="table-wrap">
        <table>
          <caption class="sr-only">Your submission history</caption>
          <thead><tr><th>#</th><th>Item</th><th class="num">Price</th><th class="num">Change</th><th>Effective</th><th>Reason</th><th>Status</th><th><span class="sr-only">Action</span></th></tr></thead>
          <tbody>
            <tr v-for="s in subs" :key="s.id">
              <td>{{ s.id }}</td>
              <td>{{ s.material }}<br><span class="small muted">{{ s.description }}</span></td>
              <td class="num">{{ s.price }} {{ s.currency }}<span class="small muted"> /{{ s.per }}</span><br><span v-if="s.previous_price" class="small muted">was {{ s.previous_price }} {{ s.previous_currency }}</span></td>
              <td class="num" :class="cls(s.change_pct)">{{ pctText(s.change_pct) }}</td>
              <td>{{ s.effective_date }}</td>
              <td class="small"><strong>{{ codeLabel(s.reason_code) }}</strong><br>{{ s.reason }}</td>
              <td><span :class="['badge', s.status]">{{ s.status }}</span><br><span v-if="s.decision_note" class="small">{{ s.decision_note }}</span></td>
              <td><button v-if="s.status === 'pending'" class="secondary" type="button" @click="withdraw(s)">Withdraw</button></td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
// Procurement (PR-11): every product's cost last year, in SAP today and re-costed with approved prices.
definePageMeta({ roles: ['procurement', 'item_manager', 'admin'] })
useHead({ title: 'Product costs' })
interface Row { product: string, description: string, old: string | null, sap: string, recost: string, deltaYear: string | null, deltaSubmissions: string, deltaTotal: string | null, deltaTotalPct: string | null, hasOldBom: boolean }
interface Resp { asOf: string, costingDate: string, reproduction: { lines: number, matched: number, maxDiff: string }, approvedCount: number, products: Row[] }
const route = useRoute()
const asOf = ref(typeof route.query.asOf === 'string' ? route.query.asOf : '')
const data = ref<Resp | null>(null)
const error = ref('')
const filter = ref('')
async function load() {
  error.value = ''
  try {
    data.value = await api<Resp>('/api/products', { query: asOf.value ? { asOf: asOf.value } : {} })
    if (!asOf.value) asOf.value = data.value.asOf
  }
  catch (e) { error.value = errMessage(e) }
}
onMounted(load)
const shown = computed(() => {
  const q = filter.value.trim().toLowerCase()
  const rows = data.value?.products ?? []
  return q ? rows.filter(r => `${r.product} ${r.description}`.toLowerCase().includes(q)) : rows
})
</script>

<template>
  <div>
    <h1>Product costs</h1>
    <p v-if="error" class="msg bad" role="alert">{{ error }}</p>
    <template v-if="data">
      <div class="card row">
        <div class="field">
          <label for="asof">Cost as of <span class="hint">(applies approved prices effective by this date)</span></label>
          <input id="asof" v-model="asOf" type="date" @change="load">
        </div>
        <div class="field" style="flex:1"><label for="q">Filter</label><input id="q" v-model="filter" placeholder="product number or name"></div>
        <div class="small muted" style="flex:2;min-width:240px">
          SAP costing date {{ data.costingDate }} · {{ data.approvedCount }} approved price(s) ·
          rebuilt {{ data.reproduction.matched }} of {{ data.reproduction.lines }} SAP cost lines exactly
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <caption class="sr-only">Material cost per product, in MYR</caption>
          <thead>
            <tr><th>Product</th><th class="num">Last year</th><th class="num">SAP today</th><th class="num">With approved prices</th><th class="num">Change vs last year</th><th class="num">From submissions</th></tr>
          </thead>
          <tbody>
            <tr v-for="r in shown" :key="r.product">
              <td><NuxtLink :to="{ path: `/products/${r.product}`, query: { asOf } }">{{ r.product }}</NuxtLink><br><span class="small muted">{{ r.description }}</span></td>
              <td class="num">{{ r.hasOldBom ? fmt(r.old) : 'no old sheet' }}</td>
              <td class="num">{{ fmt(r.sap) }}</td>
              <td class="num">{{ fmt(r.recost) }}</td>
              <td class="num" :class="cls(r.deltaTotal)">{{ signed(r.deltaTotal) }}<br><span class="small">{{ pctText(r.deltaTotalPct) }}</span></td>
              <td class="num" :class="cls(r.deltaSubmissions)">{{ signed(r.deltaSubmissions) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="small muted">All amounts in MYR per finished product. Red means the cost went up.</p>
    </template>
    <p v-else-if="!error" class="muted">Loading…</p>
  </div>
</template>

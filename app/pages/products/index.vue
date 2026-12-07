<script setup lang="ts">
// Procurement (PR-11): every product's cost last year, in SAP today and re-costed with approved prices.
definePageMeta({ roles: ['procurement', 'item_manager', 'admin'] })
useHead({ title: 'Product costs' })
interface Row { product: string, description: string, old: string | null, sap: string, recost: string, deltaYear: string | null, deltaSubmissions: string, deltaTotal: string | null, deltaTotalPct: string | null, hasOldBom: boolean }
interface Resp { asOf: string, costingDate: string, reproduction: { lines: number, matched: number, maxDiff: string }, approvedCount: number, products: Row[] }
type Key = 'product' | 'old' | 'sap' | 'recost' | 'deltaTotal' | 'deltaSubmissions'
const route = useRoute()
const asOf = ref(typeof route.query.asOf === 'string' ? route.query.asOf : '')
const data = ref<Resp | null>(null)
const error = ref('')
const filter = ref('')
const sortKey = ref<Key>('product')
const sortDir = ref<1 | -1>(1)
async function load() {
  error.value = ''
  try {
    data.value = await api<Resp>('/api/products', { query: asOf.value ? { asOf: asOf.value } : {} })
    if (!asOf.value) asOf.value = data.value.asOf
  }
  catch (e) { error.value = errMessage(e) }
}
onMounted(load)
function sortBy(k: Key) {
  if (sortKey.value === k) sortDir.value = sortDir.value === 1 ? -1 : 1
  else { sortKey.value = k; sortDir.value = k === 'product' ? 1 : -1 }
}
const ariaSort = (k: Key) => sortKey.value === k ? (sortDir.value === 1 ? 'ascending' : 'descending') : 'none'
const shown = computed(() => {
  const q = filter.value.trim().toLowerCase()
  const rows = (data.value?.products ?? []).filter(r => !q || `${r.product} ${r.description}`.toLowerCase().includes(q))
  const k = sortKey.value
  return [...rows].sort((a, b) => {
    const x = k === 'product' ? a.product : Number(a[k] ?? -Infinity)
    const y = k === 'product' ? b.product : Number(b[k] ?? -Infinity)
    return (x < y ? -1 : x > y ? 1 : 0) * sortDir.value
  })
})
function picture(desc: string): string {
  const d = desc.toUpperCase()
  if (d.includes('KETTLE')) return 'kettle'
  if (d.includes('FAN')) return 'fan'
  if (d.includes('TOASTER')) return 'toaster'
  if (d.includes('COOKER')) return 'cooker'
  return 'box'
}
const cols: { key: Key, label: string, num: boolean }[] = [
  { key: 'product', label: 'Product', num: false },
  { key: 'old', label: 'Last year', num: true },
  { key: 'sap', label: 'SAP today', num: true },
  { key: 'recost', label: 'With approved prices', num: true },
  { key: 'deltaTotal', label: 'Change vs last year', num: true },
  { key: 'deltaSubmissions', label: 'From submissions', num: true },
]
</script>

<template>
  <div>
    <PageHeader title="Product costs" icon="layers" subtitle="View and analyse product cost changes with approved prices, SAP costs and submissions." />
    <p v-if="error" class="msg bad" role="alert">{{ error }}</p>
    <template v-if="data">
      <div class="card toolbar">
        <div>
          <div class="tool-label">
            <AppIcon name="calendar" :size="22" />
            <div><label for="asof">Cost as of</label><span class="hint">(applies approved prices effective by this date)</span></div>
          </div>
          <input id="asof" v-model="asOf" type="date" @change="load">
        </div>
        <div>
          <div class="tool-label"><AppIcon name="search" :size="22" /><label for="q">Filter</label></div>
          <div class="input-icon"><AppIcon name="search" :size="18" /><input id="q" v-model="filter" type="search" placeholder="Product number or name"></div>
        </div>
        <div class="infobox" role="note">
          <AppIcon name="info" :size="22" />
          <div><strong>SAP costing date</strong>{{ data.costingDate }} · {{ data.approvedCount }} approved price(s) · rebuilt {{ data.reproduction.matched }} of {{ data.reproduction.lines }} SAP cost lines exactly</div>
        </div>
      </div>
      <div class="table-wrap">
        <table class="big">
          <caption class="sr-only">Material cost per product, in MYR. Column headers sort the table.</caption>
          <thead>
            <tr>
              <th v-for="c in cols" :key="c.key" :class="{ num: c.num }" :aria-sort="ariaSort(c.key)">
                <button type="button" class="link th-sort" style="text-decoration:none;font-weight:700" @click="sortBy(c.key)">{{ c.label }}<AppIcon :name="sortKey === c.key ? (sortDir === 1 ? 'up' : 'down') : 'sort'" :size="17" /></button>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in shown" :key="r.product">
              <td>
                <div class="prod">
                  <span class="prod-pic"><AppIcon :name="picture(r.description)" :size="32" /></span>
                  <div><NuxtLink :to="{ path: `/products/${r.product}`, query: { asOf } }">{{ r.product }}</NuxtLink><span class="desc">{{ r.description }}</span></div>
                </div>
              </td>
              <td class="num">{{ r.hasOldBom ? fmt(r.old) : 'no old sheet' }}</td>
              <td class="num">{{ fmt(r.sap) }}</td>
              <td class="num">{{ fmt(r.recost) }}</td>
              <td class="num">
                <span v-if="r.deltaTotal !== null" class="delta">
                  <span class="pill" :class="cls(r.deltaTotal) || 'flat'"><AppIcon v-if="cls(r.deltaTotal)" :name="cls(r.deltaTotal)" :size="17" />{{ signed(r.deltaTotal) }}</span>
                  <span class="small" :class="cls(r.deltaTotal)">{{ pctText(r.deltaTotalPct) }}</span>
                </span>
                <span v-else class="muted">no old sheet</span>
              </td>
              <td class="num" :class="cls(r.deltaSubmissions)">{{ signed(r.deltaSubmissions) }}</td>
            </tr>
            <tr v-if="!shown.length"><td colspan="6" class="muted">No product matches “{{ filter }}”.</td></tr>
          </tbody>
        </table>
        <p class="note" style="padding:.9rem .9rem .2rem;border-top:1px solid var(--line);margin-top:.2rem"><AppIcon name="info" :size="20" />All amounts in MYR per finished product. Red means the cost went up.</p>
      </div>
    </template>
    <p v-else-if="!error" class="muted">Loading…</p>
  </div>
</template>

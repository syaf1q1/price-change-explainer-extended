<script setup lang="ts">
definePageMeta({ roles: ['item_manager', 'admin', 'procurement'] })
useHead({ title: 'Latest approved prices' })
interface P { id: number, vendor: string, vendor_name: string, material: string, description: string, price: string, currency: string, per: number, effective_date: string, reason_code: string, reason: string, decided_at: string, sap_exported_at: string | null }
const prices = ref<P[]>([])
const filter = ref('')
onMounted(async () => { prices.value = (await api<{ prices: P[] }>('/api/manager/prices')).prices })
const shown = computed(() => {
  const q = filter.value.trim().toLowerCase()
  return q ? prices.value.filter(p => `${p.material} ${p.description} ${p.vendor_name}`.toLowerCase().includes(q)) : prices.value
})
</script>

<template>
  <div>
    <PageHeader title="Latest approved prices" crumb="Latest prices" icon="tag" subtitle="The newest approved submission for each supplier and item. Items without one use SAP's price." />
    <div class="field" style="max-width:320px"><label for="q">Filter</label><input id="q" v-model="filter" placeholder="item, description or supplier"></div>
    <p v-if="!shown.length" class="muted">No approved prices yet.</p>
    <div v-else class="table-wrap">
      <table>
        <caption class="sr-only">Latest approved price per supplier and item</caption>
        <thead><tr><th>Item</th><th>Supplier</th><th class="num">Price</th><th>Effective</th><th>Reason</th><th>SAP export</th></tr></thead>
        <tbody>
          <tr v-for="p in shown" :key="p.id">
            <td>{{ p.material }}<br><span class="small muted">{{ p.description }}</span></td>
            <td>{{ p.vendor_name }}</td>
            <td class="num">{{ p.price }} {{ p.currency }}<span class="small muted"> /{{ p.per }}</span></td>
            <td>{{ p.effective_date }}</td>
            <td class="small">{{ p.reason }} <span class="chip">S{{ p.id }}</span></td>
            <td class="small">{{ p.sap_exported_at ? when(p.sap_exported_at) : 'not yet' }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

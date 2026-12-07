<script setup lang="ts">
// The audit trail is read only (PR-4).
definePageMeta({ roles: ['admin', 'item_manager'] })
useHead({ title: 'Audit trail' })
interface E { id: number, ts: string, actor_name: string | null, actor_role: string | null, action: string, entity: string, entity_id: string | null, old_value: string | null, new_value: string | null, reason: string | null, request_id: string | null }
const entries = ref<E[]>([])
const action = ref('')
const more = ref(true)
async function load(reset = true) {
  const before = reset ? undefined : entries.value.at(-1)?.id
  const r = await api<{ entries: E[] }>('/api/audit', { query: { action: action.value || undefined, before } })
  entries.value = reset ? r.entries : [...entries.value, ...r.entries]
  more.value = r.entries.length === 200
}
onMounted(() => load())
const ACTIONS = ['', 'submission', 'price.change', 'login', 'account', 'user', 'ai.explain', 'import', 'backup', 'settings', 'sap.export', 'setup']
const short = (v: string | null) => (v ? v.length > 140 ? v.slice(0, 140) + '…' : v : '')
</script>

<template>
  <div>
    <PageHeader title="Audit trail" icon="file" subtitle="Every change: who, when, what was there before and after, and why. Entries cannot be edited or deleted." />
    <div class="field" style="max-width:260px">
      <label for="act">Show</label>
      <select id="act" v-model="action" @change="load()"><option v-for="a in ACTIONS" :key="a" :value="a">{{ a || 'everything' }}</option></select>
    </div>
    <div class="table-wrap">
      <table>
        <caption class="sr-only">Audit entries, newest first</caption>
        <thead><tr><th>#</th><th>When</th><th>Who</th><th>Action</th><th>Before → after</th><th>Reason</th></tr></thead>
        <tbody>
          <tr v-for="e in entries" :key="e.id">
            <td>{{ e.id }}</td><td class="small">{{ when(e.ts) }}</td>
            <td class="small">{{ e.actor_name ?? 'system' }}<br><span class="muted">{{ e.actor_role }}</span></td>
            <td class="small"><strong>{{ e.action }}</strong><br>{{ e.entity }} {{ e.entity_id }}</td>
            <td class="small" style="word-break:break-word"><span v-if="e.old_value" class="muted">{{ short(e.old_value) }}<br>→ </span>{{ short(e.new_value) }}</td>
            <td class="small">{{ e.reason }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <button v-if="more && entries.length" type="button" class="secondary" style="margin-top:.8rem" @click="load(false)">Show older</button>
  </div>
</template>

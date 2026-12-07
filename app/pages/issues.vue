<script setup lang="ts">
definePageMeta({ roles: ['item_manager', 'admin', 'procurement'] })
useHead({ title: 'Data issues' })
interface I { kind: string, severity: string, message: string, src_file: string | null, src_sheet: string | null, src_row: number | null, material: string | null, product: string | null, vendor: string | null }
const data = ref<{ run: { id: number, finished_at: string, status: string, sample: number } | null, issues: I[] } | null>(null)
const kind = ref('')
onMounted(async () => { data.value = await api('/api/issues') })
const kinds = computed(() => [...new Set(data.value?.issues.map(i => i.kind) ?? [])])
const shown = computed(() => (data.value?.issues ?? []).filter(i => !kind.value || i.kind === kind.value))
</script>

<template>
  <div>
    <PageHeader title="Data issues" icon="alert" subtitle="Problems the import found in the legacy files. Nothing is dropped: unknown suppliers and items are kept and listed here." />
    <template v-if="data">
      <p v-if="data.run" class="small">Import #{{ data.run.id }} · {{ when(data.run.finished_at) }}{{ data.run.sample ? ' · sample data' : '' }} · {{ data.issues.length }} issue(s)</p>
      <div class="field" style="max-width:260px">
        <label for="k">Kind</label>
        <select id="k" v-model="kind"><option value="">all</option><option v-for="k in kinds" :key="k">{{ k }}</option></select>
      </div>
      <div class="table-wrap">
        <table>
          <caption class="sr-only">Import issues</caption>
          <thead><tr><th>Severity</th><th>Kind</th><th>Message</th><th>Where</th></tr></thead>
          <tbody>
            <tr v-for="(i, n) in shown" :key="n">
              <td><span :class="['badge', i.severity === 'error' ? 'bad' : i.severity === 'warning' ? 'warn' : 'pending']">{{ i.severity }}</span></td>
              <td class="small">{{ i.kind }}</td>
              <td class="small">{{ i.message }}</td>
              <td class="small">{{ [i.src_file, i.src_sheet, i.src_row ? `row ${i.src_row}` : null].filter(Boolean).join(' / ') }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
  </div>
</template>

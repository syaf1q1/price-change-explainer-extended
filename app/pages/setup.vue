<script setup lang="ts">
// First-run pop-up (SUBMISSION 3.3): AI key with a test, the two legacy folders (or the built-in
// sample), and the first administrator. On a server (Docker) the key and folders come from the
// environment and a SETUP_TOKEN is needed instead.
useHead({ title: 'First-time setup' })
interface Status { needed: boolean, mode: 'desktop' | 'server', tokenRequired: boolean, keySet: string, model: string, exportsDir?: string, companyDir?: string, useSample: boolean, sampleAvailable: boolean }
interface FolderCheck { exports: { ok: boolean, message: string }, company: { ok: boolean, message: string } }
const st = ref<Status | null>(null)
const f = reactive({ setupToken: '', apiKey: '', model: '', useSample: false, exportsDir: '', companyDir: '', adminName: '', adminEmail: '', adminPassword: '', again: '' })
const keyResult = ref<{ ok: boolean, message: string } | null>(null)
const folders = ref<FolderCheck | null>(null)
const fields = ref<Record<string, string>>({})
const error = ref('')
const busy = ref('')

onMounted(async () => {
  st.value = await api<Status>('/api/setup/status')
  if (!st.value.needed) return navigateTo('/login')
  f.model = st.value.model
  f.exportsDir = st.value.exportsDir ?? ''
  f.companyDir = st.value.companyDir ?? ''
})
const desktop = computed(() => st.value?.mode === 'desktop')

async function testKey() {
  busy.value = 'key'; keyResult.value = null
  try { keyResult.value = await api('/api/setup/test-key', { method: 'POST', body: { apiKey: f.apiKey, model: f.model || undefined, setupToken: f.setupToken || undefined } }) }
  catch (e) { keyResult.value = { ok: false, message: errMessage(e) } }
  finally { busy.value = '' }
}
async function browse(which: 'exportsDir' | 'companyDir') {
  busy.value = which
  try {
    const r = await api<{ path: string }>('/api/setup/browse', { method: 'POST', body: {} })
    if (r.path) { f[which] = r.path; await checkFolders() }
  }
  catch (e) { error.value = errMessage(e) }
  finally { busy.value = '' }
}
async function checkFolders() {
  try { folders.value = await api<FolderCheck>('/api/setup/check-folders', { method: 'POST', body: { exportsDir: f.exportsDir, companyDir: f.companyDir, useSample: f.useSample, setupToken: f.setupToken || undefined } }) }
  catch (e) { error.value = errMessage(e) }
}
watch(() => f.useSample, () => checkFolders())

const ready = computed(() => {
  if (!f.adminName || !f.adminEmail || f.adminPassword.length < 12 || f.adminPassword !== f.again) return false
  if (st.value?.tokenRequired && !f.setupToken) return false
  if (desktop.value) {
    if (!st.value?.keySet && !keyResult.value?.ok) return false
    if (f.apiKey && !keyResult.value?.ok) return false
    if (!folders.value?.exports.ok || !folders.value?.company.ok) return false
  }
  return true
})
async function complete() {
  error.value = ''; fields.value = {}
  if (f.adminPassword !== f.again) { fields.value = { again: 'The two passwords are not the same' }; return }
  busy.value = 'save'
  try {
    const r = await api<{ ok: boolean, import: { ok: boolean, message: string } }>('/api/setup/complete', { method: 'POST', body: {
      setupToken: f.setupToken || undefined, apiKey: f.apiKey || undefined, model: f.model || undefined, useSample: f.useSample,
      exportsDir: f.useSample ? undefined : f.exportsDir || undefined, companyDir: f.useSample ? undefined : f.companyDir || undefined,
      adminName: f.adminName, adminEmail: f.adminEmail, adminPassword: f.adminPassword,
    } })
    if (!r.import.ok) alert(`Setup is saved, but the import failed: ${r.import.message}. Open Administration to fix the folders and import again.`)
    await refreshMe()
    await navigateTo('/admin')
  }
  catch (e) { error.value = errMessage(e); fields.value = errFields(e) }
  finally { busy.value = '' }
}
</script>

<template>
  <div v-if="st" style="max-width:760px;margin:0 auto">
    <PageHeader title="First-time setup" crumb="Setup" icon="sliders" subtitle="This page appears once. It sets up the system and creates the first administrator account." />
    <form novalidate @submit.prevent="complete">
      <section v-if="st.tokenRequired" class="card">
        <h2 style="margin-top:0">Setup token</h2>
        <div class="field">
          <label for="tok">Setup token <span class="hint">(the SETUP_TOKEN value from the server's environment)</span></label>
          <input id="tok" v-model="f.setupToken" type="password" autocomplete="off">
        </div>
      </section>

      <section v-if="desktop" class="card">
        <h2 style="margin-top:0">1. AI key</h2>
        <p class="small muted">Get a key at platform.openai.com/api-keys. It is kept on this computer only and never shown in full again.</p>
        <p v-if="st.keySet" class="msg info">A key is already set ({{ st.keySet }}). Leave the box empty to keep it.</p>
        <div class="row">
          <div class="field" style="flex:2">
            <label for="key">AI key</label>
            <input id="key" v-model="f.apiKey" type="password" autocomplete="off" placeholder="sk-…" :aria-invalid="!!fields.apiKey" @input="keyResult = null">
            <p v-if="fields.apiKey" class="err">{{ fields.apiKey }}</p>
          </div>
          <div class="field" style="flex:1">
            <label for="model">Model</label>
            <input id="model" v-model="f.model" @input="keyResult = null">
          </div>
          <div class="field" style="min-width:auto">
            <button type="button" class="secondary" :disabled="!f.apiKey || busy === 'key'" @click="testKey">{{ busy === 'key' ? 'Testing…' : 'Test key' }}</button>
          </div>
        </div>
        <p v-if="keyResult" :class="['msg', keyResult.ok ? 'ok' : 'bad']" role="status">{{ keyResult.message }}</p>
      </section>

      <section v-if="desktop" class="card">
        <h2 style="margin-top:0">2. Legacy files</h2>
        <p class="small muted">Two folders: the SAP export files, and the company files (price lists and old BOMs). They are read only, never changed.</p>
        <label v-if="st.sampleAvailable" style="font-weight:400"><input v-model="f.useSample" type="checkbox"> Use the built-in sample data instead (for trying the system; adds demonstration accounts)</label>
        <template v-if="!f.useSample">
          <div class="row" style="margin-top:.6rem">
            <div class="field" style="flex:1">
              <label for="exp">SAP exports folder</label>
              <input id="exp" v-model="f.exportsDir" :aria-invalid="!!fields.exportsDir" @change="checkFolders">
            </div>
            <div class="field" style="min-width:auto"><button type="button" class="secondary" :disabled="!!busy" @click="browse('exportsDir')">Browse…</button></div>
          </div>
          <div class="row">
            <div class="field" style="flex:1">
              <label for="comp">Company files folder</label>
              <input id="comp" v-model="f.companyDir" :aria-invalid="!!fields.companyDir" @change="checkFolders">
            </div>
            <div class="field" style="min-width:auto"><button type="button" class="secondary" :disabled="!!busy" @click="browse('companyDir')">Browse…</button></div>
          </div>
        </template>
        <ul v-if="folders" class="small" role="status">
          <li :class="folders.exports.ok ? 'down' : 'up'">SAP exports: {{ folders.exports.message }}</li>
          <li :class="folders.company.ok ? 'down' : 'up'">Company files: {{ folders.company.message }}</li>
        </ul>
      </section>

      <section class="card">
        <h2 style="margin-top:0">{{ desktop ? '3. ' : '' }}First administrator</h2>
        <div class="field"><label for="an">Name</label><input id="an" v-model="f.adminName" autocomplete="name"></div>
        <div class="field"><label for="ae">E-mail</label><input id="ae" v-model="f.adminEmail" type="email" autocomplete="username"></div>
        <div class="field">
          <label for="ap">Password <span class="hint">(at least 12 characters)</span></label>
          <input id="ap" v-model="f.adminPassword" type="password" autocomplete="new-password" :aria-invalid="!!fields.adminPassword">
          <p v-if="fields.adminPassword" class="err">{{ fields.adminPassword }}</p>
        </div>
        <div class="field">
          <label for="ap2">Password again</label>
          <input id="ap2" v-model="f.again" type="password" autocomplete="new-password" :aria-invalid="!!fields.again">
          <p v-if="fields.again" class="err">{{ fields.again }}</p>
        </div>
      </section>
      <p v-if="error" class="msg bad" role="alert">{{ error }}</p>
      <button type="submit" :disabled="!ready || busy === 'save'">{{ busy === 'save' ? 'Setting up and importing…' : 'Finish setup' }}</button>
    </form>
  </div>
  <p v-else class="muted">Loading…</p>
</template>

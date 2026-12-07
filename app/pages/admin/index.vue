<script setup lang="ts">
// Administration (PR-6, PR-9, PR-5): accounts, legacy import, backups, AI usage, settings, audit check.
definePageMeta({ roles: ['admin'] })
useHead({ title: 'Administration' })
interface User { id: number, email: string, name: string, role: Role, vendor: string | null, vendor_name: string | null, disabled: number, locked_until: string | null, failed_logins: number, created_at: string, last_login_at: string | null, must_change_password: number }
interface Sys {
  imports: { id: number, started_at: string, finished_at: string | null, status: string, sample: number, costing_date: string | null, counts: string | null, message: string | null }[]
  backups: { file: string, bytes: number, created: string }[]
  ai: { model: string, key: string, spentTodayUsd: string, capUsd: number, callsToday: number }
  settings: { mode: string, sample: boolean, exportsDir: string | null, companyDir: string | null, database: string, flagPct: number, cookieSecure: string }
  audit: { ok: boolean, brokenAt: number | null, count: number }
}
const users = ref<User[]>([])
const vendors = ref<{ lifnr: string, name: string, country: string }[]>([])
const sys = ref<Sys | null>(null)
const msg = ref<{ kind: string, text: string } | null>(null)
const busy = ref('')
const nu = reactive({ name: '', email: '', role: 'supplier' as Role, vendor: '', password: '' })
const nuFields = ref<Record<string, string>>({})
const st = reactive({ apiKey: '', model: '', keyOk: false, keyMsg: '', useSample: false, exportsDir: '', companyDir: '' })
const stFields = ref<Record<string, string>>({})

async function load() {
  const [u, s] = await Promise.all([api<{ users: User[], vendors: typeof vendors.value }>('/api/admin/users'), api<Sys>('/api/admin/system')])
  users.value = u.users; vendors.value = u.vendors; sys.value = s
  st.model = s.ai.model; st.useSample = s.settings.sample
  if (!s.settings.sample) { st.exportsDir = s.settings.exportsDir ?? ''; st.companyDir = s.settings.companyDir ?? '' }
}
onMounted(load)
const say = (kind: string, text: string) => { msg.value = { kind, text } }

async function createUser() {
  nuFields.value = {}
  busy.value = 'user'
  try {
    await api('/api/admin/users', { method: 'POST', body: { ...nu, vendor: nu.role === 'supplier' ? nu.vendor : null } })
    say('ok', `Account created for ${nu.email}. Give them the first password; they must change it when they sign in.`)
    Object.assign(nu, { name: '', email: '', vendor: '', password: '' })
    await load()
  }
  catch (e) { nuFields.value = errFields(e); say('bad', errMessage(e)) }
  finally { busy.value = '' }
}
async function update(u: User, change: Record<string, unknown>, done: string) {
  try { await api(`/api/admin/users/${u.id}`, { method: 'PATCH', body: change }); say('ok', done); await load() }
  catch (e) { say('bad', errMessage(e)) }
}
function resetPassword(u: User) {
  const p = prompt(`New first password for ${u.email} (at least 12 characters). They must change it at the next sign-in.`)
  if (p) update(u, { resetPassword: p }, `Password reset for ${u.email}.`)
}
async function runImport() {
  busy.value = 'import'
  try {
    const r = await api<{ ok: boolean, message: string }>('/api/admin/import', { method: 'POST', body: {} })
    say(r.ok ? 'ok' : 'bad', r.message); await load()
  }
  catch (e) { say('bad', errMessage(e)) }
  finally { busy.value = '' }
}
async function backup() {
  busy.value = 'backup'
  try { const b = await api<{ file: string }>('/api/admin/backup', { method: 'POST', body: {} }); say('ok', `Backup ${b.file} made.`); await load() }
  catch (e) { say('bad', errMessage(e)) }
  finally { busy.value = '' }
}
async function testKey() {
  st.keyMsg = ''
  try { const r = await api<{ ok: boolean, message: string }>('/api/setup/test-key', { method: 'POST', body: { apiKey: st.apiKey, model: st.model } }); st.keyOk = r.ok; st.keyMsg = r.message }
  catch (e) { st.keyOk = false; st.keyMsg = errMessage(e) }
}
async function saveSettings(what: 'key' | 'folders') {
  stFields.value = {}
  try {
    const bodyData = what === 'key' ? { apiKey: st.apiKey || undefined, model: st.model } : { useSample: st.useSample, exportsDir: st.exportsDir, companyDir: st.companyDir }
    await api('/api/admin/settings', { method: 'POST', body: bodyData })
    say('ok', what === 'key' ? 'AI settings saved.' : 'Folders saved. Press Import again to load them.')
    st.apiKey = ''; st.keyOk = false; st.keyMsg = ''
    await load()
  }
  catch (e) { stFields.value = errFields(e); say('bad', errMessage(e)) }
}
const counts = (c: string | null) => { try { return Object.entries(JSON.parse(c ?? '{}')).map(([k, v]) => `${v} ${k}`).join(', ') } catch { return '' } }
const locked = (u: User) => !!u.locked_until && u.locked_until > new Date().toISOString()
</script>

<template>
  <div>
    <PageHeader title="Administration" icon="shield" subtitle="Accounts, legacy data import, backups, AI usage and settings." />
    <p v-if="msg" :class="['msg', msg.kind]" role="status">{{ msg.text }}</p>
    <template v-if="sys">
      <div class="grid">
        <div class="card"><div class="small muted">Last import</div><div class="stat">{{ sys.imports[0]?.status ?? 'none' }}</div><div class="small">{{ sys.imports[0] ? when(sys.imports[0].finished_at ?? sys.imports[0].started_at) : '' }}{{ sys.imports[0]?.sample ? ' · sample data' : '' }}</div></div>
        <div class="card"><div class="small muted">AI today</div><div class="stat">US${{ sys.ai.spentTodayUsd }}</div><div class="small">{{ sys.ai.callsToday }} calls · cap US${{ sys.ai.capUsd }} · {{ sys.ai.model }}</div></div>
        <div class="card"><div class="small muted">Audit trail</div><div class="stat" :class="sys.audit.ok ? 'down' : 'up'">{{ sys.audit.ok ? 'Intact' : 'Broken' }}</div><div class="small">{{ sys.audit.count }} entries<template v-if="!sys.audit.ok"> · first bad entry #{{ sys.audit.brokenAt }}</template></div></div>
        <div class="card"><div class="small muted">Last backup</div><div class="stat">{{ sys.backups[0] ? when(sys.backups[0].created) : 'none' }}</div><div class="small">{{ sys.backups.length }} kept</div></div>
      </div>

      <section class="card" aria-labelledby="users-h">
        <h2 id="users-h" style="margin-top:0">Accounts</h2>
        <div class="table-wrap">
          <table>
            <caption class="sr-only">All accounts</caption>
            <thead><tr><th>Name</th><th>Role</th><th>State</th><th>Last sign-in</th><th><span class="sr-only">Actions</span></th></tr></thead>
            <tbody>
              <tr v-for="u in users" :key="u.id">
                <td>{{ u.name }}<br><span class="small muted">{{ u.email }}</span></td>
                <td>{{ ROLE_LABELS[u.role] }}<br><span v-if="u.vendor_name" class="small muted">{{ u.vendor_name }}</span></td>
                <td><span v-if="u.disabled" class="badge bad">disabled</span><span v-else-if="locked(u)" class="badge warn">locked</span><span v-else class="badge ok">active</span><span v-if="u.must_change_password" class="small muted"> must change password</span></td>
                <td class="small">{{ when(u.last_login_at) }}</td>
                <td class="row">
                  <button v-if="locked(u)" type="button" class="secondary" @click="update(u, { unlock: true }, `${u.email} unlocked.`)">Unlock</button>
                  <button type="button" class="secondary" @click="resetPassword(u)">Reset password</button>
                  <button type="button" :class="u.disabled ? 'secondary' : 'danger'" @click="update(u, { disabled: !u.disabled }, `${u.email} ${u.disabled ? 'enabled' : 'disabled'}.`)">{{ u.disabled ? 'Enable' : 'Disable' }}</button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <h3>New account</h3>
        <form class="row" novalidate @submit.prevent="createUser">
          <div class="field"><label for="nn">Name</label><input id="nn" v-model="nu.name" :aria-invalid="!!nuFields.name"></div>
          <div class="field"><label for="ne">E-mail</label><input id="ne" v-model="nu.email" type="email" :aria-invalid="!!nuFields.email"></div>
          <div class="field"><label for="nr">Role</label><select id="nr" v-model="nu.role"><option v-for="(l, r) in ROLE_LABELS" :key="r" :value="r">{{ l }}</option></select></div>
          <div v-if="nu.role === 'supplier'" class="field"><label for="nv">SAP vendor</label><select id="nv" v-model="nu.vendor" :aria-invalid="!!nuFields.vendor"><option value="" disabled>Choose</option><option v-for="v in vendors" :key="v.lifnr" :value="v.lifnr">{{ v.name }} ({{ v.lifnr }})</option></select></div>
          <div class="field"><label for="np">First password</label><input id="np" v-model="nu.password" type="text" autocomplete="off" :aria-invalid="!!nuFields.password"></div>
          <div class="field" style="min-width:auto"><button type="submit" :disabled="busy === 'user'">Create</button></div>
        </form>
      </section>

      <section class="card" aria-labelledby="imp-h">
        <h2 id="imp-h" style="margin-top:0">Legacy data</h2>
        <p class="small muted">Reads the SAP exports and the company Excel files again (read only). Users, submissions and the audit trail are kept.</p>
        <p class="small">SAP exports: {{ sys.settings.exportsDir ?? 'not set' }}<br>Company files: {{ sys.settings.companyDir ?? 'not set' }}</p>
        <button type="button" :disabled="busy === 'import'" @click="runImport">{{ busy === 'import' ? 'Importing…' : 'Import again' }}</button>
        <div class="table-wrap" style="margin-top:.8rem">
          <table>
            <caption class="sr-only">Recent imports</caption>
            <thead><tr><th>#</th><th>Finished</th><th>Status</th><th>Costing date</th><th>Read</th></tr></thead>
            <tbody><tr v-for="i in sys.imports" :key="i.id"><td>{{ i.id }}</td><td class="small">{{ when(i.finished_at) }}</td><td><span :class="['badge', i.status === 'ok' ? 'ok' : i.status === 'failed' ? 'bad' : 'warn']">{{ i.status }}</span><br><span v-if="i.status !== 'ok'" class="small">{{ i.message }}</span></td><td>{{ i.costing_date }}</td><td class="small">{{ counts(i.counts) }}</td></tr></tbody>
          </table>
        </div>
        <p class="small"><NuxtLink to="/issues">See data issues found by the import</NuxtLink></p>
      </section>

      <section class="card" aria-labelledby="bk-h">
        <h2 id="bk-h" style="margin-top:0">Backups</h2>
        <p class="small muted">Stored next to the database. Restore with <code>npm run restore</code> while the app is stopped (see the runbook).</p>
        <button type="button" :disabled="busy === 'backup'" @click="backup">Back up now</button>
        <ul class="small"><li v-for="b in sys.backups" :key="b.file">{{ b.file }} · {{ (b.bytes / 1024).toFixed(0) }} KB · {{ when(b.created) }}</li></ul>
      </section>

      <section class="card" aria-labelledby="set-h">
        <h2 id="set-h" style="margin-top:0">Settings</h2>
        <p class="small">Mode: {{ sys.settings.mode }} · database {{ sys.settings.database }} · AI key {{ sys.ai.key || 'not set' }} · flag changes above {{ sys.settings.flagPct }}%</p>
        <template v-if="sys.settings.mode === 'desktop'">
          <h3>AI key</h3>
          <div class="row">
            <div class="field" style="flex:2"><label for="sk">New AI key</label><input id="sk" v-model="st.apiKey" type="password" autocomplete="off" :aria-invalid="!!stFields.apiKey" @input="st.keyOk = false"></div>
            <div class="field"><label for="sm">Model</label><input id="sm" v-model="st.model"></div>
            <div class="field row" style="min-width:auto">
              <button type="button" class="secondary" :disabled="!st.apiKey" @click="testKey">Test key</button>
              <button type="button" :disabled="!!st.apiKey && !st.keyOk" @click="saveSettings('key')">Save</button>
            </div>
          </div>
          <p v-if="st.keyMsg" :class="['msg', st.keyOk ? 'ok' : 'bad']">{{ st.keyMsg }}</p>
          <h3>Folders</h3>
          <label style="font-weight:400"><input v-model="st.useSample" type="checkbox"> Use the built-in sample data</label>
          <div v-if="!st.useSample" class="row" style="margin-top:.5rem">
            <div class="field" style="flex:1"><label for="se">SAP exports folder</label><input id="se" v-model="st.exportsDir" :aria-invalid="!!stFields.exportsDir"><p v-if="stFields.exportsDir" class="err">{{ stFields.exportsDir }}</p></div>
            <div class="field" style="flex:1"><label for="sc">Company files folder</label><input id="sc" v-model="st.companyDir" :aria-invalid="!!stFields.companyDir"><p v-if="stFields.companyDir" class="err">{{ stFields.companyDir }}</p></div>
          </div>
          <button type="button" class="secondary" @click="saveSettings('folders')">Save folders</button>
        </template>
        <p v-else class="small muted">On a server the settings come from the environment. Change them there and restart (docs/runbook.md).</p>
      </section>
    </template>
  </div>
</template>

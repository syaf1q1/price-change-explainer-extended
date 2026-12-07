<script setup lang="ts">
useHead({ title: 'Change password' })
const me = useMe()
const current = ref('')
const next = ref('')
const again = ref('')
const fields = ref<Record<string, string>>({})
const error = ref('')
const done = ref(false)
async function submit() {
  error.value = ''
  fields.value = {}
  if (next.value !== again.value) { fields.value = { again: 'The two new passwords are not the same' }; return }
  try {
    await api('/api/auth/password', { method: 'POST', body: { current: current.value, next: next.value } })
    done.value = true
    const m = await refreshMe()
    setTimeout(() => navigateTo(HOME[m.user!.role]), 1200)
  }
  catch (e) { error.value = errMessage(e); fields.value = errFields(e) }
}
</script>

<template>
  <div class="narrow card">
    <div class="login-head"><div class="tile"><AppIcon name="lock" :size="32" /></div><h1>Change password</h1></div>
    <p v-if="me.user?.mustChangePassword" class="msg info">Choose your own password before you continue.</p>
    <form novalidate @submit.prevent="submit">
      <div class="field">
        <label for="cur">Current password</label>
        <input id="cur" v-model="current" type="password" autocomplete="current-password" :aria-invalid="!!fields.current" aria-describedby="cur-err">
        <p v-if="fields.current" id="cur-err" class="err">{{ fields.current }}</p>
      </div>
      <div class="field">
        <label for="new">New password <span class="hint">(at least 12 characters, mix letters with numbers or symbols)</span></label>
        <input id="new" v-model="next" type="password" autocomplete="new-password" :aria-invalid="!!fields.next" aria-describedby="new-err">
        <p v-if="fields.next" id="new-err" class="err">{{ fields.next }}</p>
      </div>
      <div class="field">
        <label for="again">New password again</label>
        <input id="again" v-model="again" type="password" autocomplete="new-password" :aria-invalid="!!fields.again" aria-describedby="again-err">
        <p v-if="fields.again" id="again-err" class="err">{{ fields.again }}</p>
      </div>
      <p v-if="error" class="msg bad" role="alert">{{ error }}</p>
      <p v-if="done" class="msg ok" role="status">Password changed.</p>
      <button type="submit" :disabled="!current || !next || !again">Change password</button>
    </form>
  </div>
</template>

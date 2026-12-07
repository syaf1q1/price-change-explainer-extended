<script setup lang="ts">
useHead({ title: 'Sign in' })
const email = ref('')
const password = ref('')
const error = ref('')
const busy = ref(false)
async function submit() {
  error.value = ''
  busy.value = true
  try {
    await api('/api/auth/login', { method: 'POST', body: { email: email.value, password: password.value } })
    const me = await refreshMe()
    await navigateTo(me.user?.mustChangePassword ? '/password' : HOME[me.user!.role])
  }
  catch (e) { error.value = errMessage(e) }
  finally { busy.value = false }
}
</script>

<template>
  <div class="narrow card">
    <div class="login-head"><div class="tile"><AppIcon name="logo" :size="34" /></div><h1>Sign in</h1></div>
    <form novalidate @submit.prevent="submit">
      <div class="field">
        <label for="email">E-mail</label>
        <input id="email" v-model="email" type="email" autocomplete="username" required>
      </div>
      <div class="field">
        <label for="password">Password</label>
        <input id="password" v-model="password" type="password" autocomplete="current-password" required>
      </div>
      <p v-if="error" class="msg bad" role="alert">{{ error }}</p>
      <button type="submit" :disabled="busy || !email || !password">{{ busy ? 'Signing in…' : 'Sign in' }}</button>
    </form>
    <p class="small muted">Accounts are created by the administrator. Forgot your password? Ask the administrator to reset it.</p>
    <p class="small muted">This system keeps your name and work e-mail only to record who submitted and approved each price. Ask the administrator to see or correct your data.</p>
  </div>
</template>

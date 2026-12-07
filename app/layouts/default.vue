<script setup lang="ts">
const me = useMe()
const route = useRoute()
const links = computed(() => {
  const r = me.value.user?.role
  if (!r || me.value.user?.mustChangePassword) return []
  const l: { to: string, label: string }[] = []
  if (r === 'supplier') l.push({ to: '/supplier', label: 'My prices' })
  if (r === 'item_manager') l.push({ to: '/manager', label: 'Approvals' }, { to: '/manager/prices', label: 'Latest prices' })
  if (r === 'procurement' || r === 'item_manager' || r === 'admin') l.push({ to: '/products', label: 'Product costs' })
  if (r !== 'supplier') l.push({ to: '/issues', label: 'Data issues' })
  if (r === 'admin') l.push({ to: '/admin', label: 'Administration' })
  if (r === 'admin' || r === 'item_manager') l.push({ to: '/audit', label: 'Audit trail' })
  return l
})
async function signOut() {
  try { await api('/api/auth/logout', { method: 'POST' }) }
  catch { /* signed out anyway */ }
  me.value = { loaded: true, user: null, unread: 0, setupNeeded: false }
  await navigateTo('/login')
}
watch(() => route.path, () => { if (me.value.user) refreshMe() })
</script>

<template>
  <div>
    <a class="skip" href="#main">Skip to content</a>
    <header class="top">
      <div class="bar">
        <span class="brand">Price change explainer</span>
        <nav v-if="links.length" aria-label="Main">
          <NuxtLink v-for="l in links" :key="l.to" :to="l.to">{{ l.label }}</NuxtLink>
        </nav>
        <span class="spacer" />
        <template v-if="me.user">
          <NuxtLink to="/notifications" :aria-label="`Messages, ${me.unread} unread`">Messages<span v-if="me.unread" class="badge warn" style="margin-left:.3rem">{{ me.unread }}</span></NuxtLink>
          <span class="who">{{ me.user.name }} · {{ ROLE_LABELS[me.user.role] }}<template v-if="me.user.vendorName"> · {{ me.user.vendorName }}</template></span>
          <NuxtLink to="/password">Password</NuxtLink>
          <button class="link" type="button" @click="signOut">Sign out</button>
        </template>
      </div>
    </header>
    <main id="main" tabindex="-1">
      <slot />
    </main>
  </div>
</template>

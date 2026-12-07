<script setup lang="ts">
const me = useMe()
const route = useRoute()
const links = computed(() => {
  const r = me.value.user?.role
  if (!r || me.value.user?.mustChangePassword) return []
  const l: { to: string, label: string, icon: string }[] = []
  if (r === 'supplier') l.push({ to: '/supplier', label: 'My prices', icon: 'edit' })
  if (r === 'item_manager') l.push({ to: '/manager', label: 'Approvals', icon: 'check' }, { to: '/manager/prices', label: 'Latest prices', icon: 'tag' })
  if (r === 'procurement' || r === 'item_manager' || r === 'admin') l.push({ to: '/products', label: 'Product costs', icon: 'layers' })
  if (r !== 'supplier') l.push({ to: '/issues', label: 'Data issues', icon: 'alert' })
  if (r === 'admin') l.push({ to: '/admin', label: 'Administration', icon: 'shield' })
  if (r === 'admin' || r === 'item_manager') l.push({ to: '/audit', label: 'Audit trail', icon: 'file' })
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
  <div class="shell">
    <a class="skip" href="#main">Skip to content</a>
    <header class="top">
      <div class="bar">
        <NuxtLink to="/" class="brand" aria-label="Price change explainer, home">
          <AppIcon name="logo" :size="34" class="brand-logo" />
          <span class="brand-sep" aria-hidden="true" />
          <span class="brand-name">Price change explainer</span>
        </NuxtLink>
        <nav v-if="links.length" aria-label="Main" class="mainnav">
          <NuxtLink v-for="l in links" :key="l.to" :to="l.to" class="navlink" :class="{ active: route.path === l.to || (l.to !== '/manager' && route.path.startsWith(l.to + '/')) }"><AppIcon :name="l.icon" :size="19" /><span>{{ l.label }}</span></NuxtLink>
        </nav>
        <span class="spacer" />
        <div v-if="me.user" class="usernav">
          <NuxtLink to="/notifications" class="navlink" :aria-label="`Messages, ${me.unread} unread`">
            <span class="iconwrap"><AppIcon name="message" :size="19" /><span v-if="me.unread" class="dot" /></span><span>Messages</span><span v-if="me.unread" class="count">{{ me.unread }}</span>
          </NuxtLink>
          <span class="vsep" aria-hidden="true" />
          <div class="who">
            <span class="who-name">{{ me.user.name }}</span>
            <span class="who-role">{{ ROLE_LABELS[me.user.role] }}<template v-if="me.user.vendorName"> · {{ me.user.vendorName }}</template></span>
          </div>
          <span class="vsep" aria-hidden="true" />
          <NuxtLink to="/password" class="navlink"><AppIcon name="lock" :size="19" /><span>Password</span></NuxtLink>
          <button class="navlink" type="button" @click="signOut"><AppIcon name="logout" :size="19" /><span>Sign out</span></button>
        </div>
      </div>
    </header>
    <main id="main" tabindex="-1">
      <slot />
    </main>
  </div>
</template>

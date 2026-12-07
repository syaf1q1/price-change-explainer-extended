<script setup lang="ts">
// Simulated e-mail: in this version messages are shown here instead of being sent (see README).
useHead({ title: 'Messages' })
const msgs = ref<{ id: number, created_at: string, subject: string, body: string, read_at: string | null }[]>([])
onMounted(async () => {
  msgs.value = (await api<{ messages: typeof msgs.value }>('/api/notifications')).messages
  if (msgs.value.some(m => !m.read_at)) { await api('/api/notifications/read', { method: 'POST', body: {} }); await refreshMe() }
})
</script>

<template>
  <div>
    <PageHeader title="Messages" icon="message" subtitle="E-mail is simulated in this version: messages that would be e-mailed appear here." />
    <p v-if="!msgs.length" class="muted">No messages.</p>
    <article v-for="m in msgs" :key="m.id" class="card">
      <h2 style="margin:0;font-size:1.05rem">{{ m.subject }} <span v-if="!m.read_at" class="badge warn">new</span></h2>
      <p class="small muted" style="margin:.2rem 0">{{ when(m.created_at) }}</p>
      <p style="margin:0">{{ m.body }}</p>
    </article>
  </div>
</template>

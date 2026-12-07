<script setup lang="ts">
defineProps<{ ids: string[], reasons: Record<string, { text: string | null, supplier: string }> }>()
</script>

<template>
  <span><span v-for="id in ids" :key="id" class="chip" :title="reasons[id] ? `${reasons[id].supplier}: ${reasons[id].text ?? ''}` : id">{{ id }}</span></span>
</template>

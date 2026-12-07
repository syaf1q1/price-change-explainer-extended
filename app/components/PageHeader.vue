<script setup lang="ts">
// Breadcrumb, icon tile, page title and one-line description, the same on every page.
defineProps<{ title: string, crumb?: string, subtitle?: string, icon?: string, trail?: { to: string | Record<string, unknown>, label: string }[] }>()
</script>

<template>
  <div class="page-head">
    <nav aria-label="Breadcrumb" class="crumbs">
      <ol>
        <li><NuxtLink to="/" aria-label="Home"><AppIcon name="home" :size="18" /></NuxtLink></li>
        <li><AppIcon name="chevron" :size="14" /><span>Price change explainer</span></li>
        <li v-for="t in trail ?? []" :key="t.label"><AppIcon name="chevron" :size="14" /><NuxtLink :to="t.to">{{ t.label }}</NuxtLink></li>
        <li><AppIcon name="chevron" :size="14" /><span aria-current="page" class="current">{{ crumb ?? title }}</span></li>
      </ol>
    </nav>
    <div class="title-row">
      <div class="tile"><AppIcon :name="icon ?? 'layers'" :size="34" /></div>
      <div class="title-text">
        <h1><slot name="title">{{ title }}</slot></h1>
        <p v-if="subtitle || $slots.subtitle" class="sub"><slot name="subtitle">{{ subtitle }}</slot></p>
      </div>
      <div v-if="$slots.actions" class="title-actions"><slot name="actions" /></div>
    </div>
  </div>
</template>

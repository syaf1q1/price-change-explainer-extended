<script setup lang="ts">
// Small line icons drawn as SVG elements (no icon library, no v-html). Decorative: hidden from screen readers.
type El = { t: 'path', d: string } | { t: 'circle', cx: number, cy: number, r: number } | { t: 'rect', x: number, y: number, w: number, h: number, rx: number }
const p = (d: string): El => ({ t: 'path', d })
const c = (cx: number, cy: number, r: number): El => ({ t: 'circle', cx, cy, r })
const ICONS: Record<string, El[]> = {
  logo: [p('M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z'), p('m3.3 7 8.7 5 8.7-5'), p('M12 22V12')],
  box: [p('M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z'), p('m3.3 7 8.7 5 8.7-5'), p('M12 22V12')],
  check: [c(12, 12, 10), p('m9 12 2 2 4-4')],
  tag: [p('M12.6 2.6A2 2 0 0 0 11.2 2H4a2 2 0 0 0-2 2v7.2a2 2 0 0 0 .6 1.4l8.7 8.7a2.4 2.4 0 0 0 3.4 0l6.6-6.6a2.4 2.4 0 0 0 0-3.4Z'), c(7.5, 7.5, 1)],
  layers: [p('M12.8 2.2a2 2 0 0 0-1.6 0L2.6 6.1a1 1 0 0 0 0 1.8l8.6 3.9a2 2 0 0 0 1.6 0l8.6-3.9a1 1 0 0 0 0-1.8Z'), p('m22 12.6-9.2 4.2a2 2 0 0 1-1.6 0L2 12.6'), p('m22 17.6-9.2 4.2a2 2 0 0 1-1.6 0L2 17.6')],
  alert: [p('m21.7 18-8-14a2 2 0 0 0-3.5 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3'), p('M12 9v4'), p('M12 17h.01')],
  file: [p('M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z'), p('M14 2v4a2 2 0 0 0 2 2h4'), p('M16 13H8'), p('M16 17H8'), p('M10 9H8')],
  message: [p('M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2Z')],
  lock: [{ t: 'rect', x: 3, y: 11, w: 18, h: 11, rx: 2 }, p('M7 11V7a5 5 0 0 1 10 0v4')],
  logout: [p('M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4'), p('m16 17 5-5-5-5'), p('M21 12H9')],
  home: [p('m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z'), p('M9 22V12h6v10')],
  chevron: [p('m9 18 6-6-6-6')],
  calendar: [{ t: 'rect', x: 3, y: 4, w: 18, h: 18, rx: 2 }, p('M16 2v4'), p('M8 2v4'), p('M3 10h18')],
  search: [c(11, 11, 8), p('m21 21-4.3-4.3')],
  info: [c(12, 12, 10), p('M12 16v-4'), p('M12 8h.01')],
  up: [p('m5 12 7-7 7 7'), p('M12 19V5')],
  down: [p('M12 5v14'), p('m19 12-7 7-7-7')],
  sort: [p('m21 16-4 4-4-4'), p('M17 20V4'), p('m3 8 4-4 4 4'), p('M7 4v16')],
  shield: [p('M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z')],
  users: [p('M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2'), c(9, 7, 4), p('M22 21v-2a4 4 0 0 0-3-3.9'), p('M16 3.1a4 4 0 0 1 0 7.8')],
  edit: [p('M12 20h9'), p('M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z')],
  sliders: [p('M4 21v-7'), p('M4 10V3'), p('M12 21v-9'), p('M12 8V3'), p('M20 21v-5'), p('M20 12V3'), p('M1 14h6'), p('M9 8h6'), p('M17 16h6')],
  download: [p('M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4'), p('m7 10 5 5 5-5'), p('M12 15V3')],
  spark: [p('M12 3l1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2Z'), p('M19 3v4'), p('M17 5h4')],
  list: [p('M8 6h13'), p('M8 12h13'), p('M8 18h13'), p('M3 6h.01'), p('M3 12h.01'), p('M3 18h.01')],
  // product pictures
  cooker: [p('M4 11h16v6a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4Z'), p('M3 11h18'), p('M6 11a6 4.5 0 0 1 12 0'), p('M12 6.5V5'), c(12, 16, 1.6)],
  kettle: [p('M6 9h10l1.2 11a1 1 0 0 1-1 1H5.8a1 1 0 0 1-1-1Z'), p('M8 9V7a3 3 0 0 1 6 0v2'), p('m16.4 12 3.6-3'), p('M5 17h12')],
  fan: [c(12, 10, 8), c(12, 10, 1.6), p('M12 2.5v5.9'), p('m5.5 14 5.1-3'), p('m18.5 14-5.1-3'), p('M12 18v4'), p('M8 22h8')],
  toaster: [p('M4 10a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z'), p('M9 5V3'), p('M15 5V3'), p('M17 12v4')],
}
const props = withDefaults(defineProps<{ name: string, size?: number }>(), { size: 20 })
const els = computed(() => ICONS[props.name] ?? ICONS.box!)
</script>

<template>
  <svg class="icon" :width="size" :height="size" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
    <template v-for="(e, i) in els" :key="i">
      <path v-if="e.t === 'path'" :d="e.d" />
      <circle v-else-if="e.t === 'circle'" :cx="e.cx" :cy="e.cy" :r="e.r" />
      <rect v-else :x="e.x" :y="e.y" :width="e.w" :height="e.h" :rx="e.rx" />
    </template>
  </svg>
</template>

<script setup lang="ts">
const paths = {
  circle: '',
  message: 'M4 4h16v12H9l-5 4V4zm4 6h1m3 0h1m3 0h1',
  mail: 'M3 6h18v12H3V6Zm0 0 9 7 9-7',
  bed: 'M3 19v-9m18 9V9H9v6M3 17h18M5 13h3',
  bus: 'M5 6c0-2 14-2 14 0v11H5V6zm0 5h14m-11 3h1m6 0h1M8 17v3m8-3v3',
  globe: 'M3 12h18M12 3c5 5 5 13 0 18-5-5-5-13 0-18Z',
  map: 'm3 5 6-2 6 2 6-2v16l-6 2-6-2-6 2V5Zm6-2v16m6-14v16',
  bag: 'M9 6V3h6v3M9 10v7m6-7v7',
  book: 'M12 5C8 2 4 3 3 4v16c4-2 7-1 9 1 2-2 5-3 9-1V4c-3-1-6-1-9 1Zm0 0v16',
  calendar: 'M7 3v4m10-4v4M3 11h18m-13 4h1m6 0h1m-8 3h1',
  user: 'M4 21v-2a8 8 0 0 1 16 0v2',
  sun: 'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
  cloud: 'M7 19a4 4 0 1 1 .6-8 6 6 0 0 1 11.5 1.4A3.4 3.4 0 0 1 18.6 19H7Z',
  rain: 'M6.5 14a3.5 3.5 0 1 1 .5-7 5.5 5.5 0 0 1 10.5 1 3 3 0 0 1-.5 6H6.5ZM8 17l-1 3m6-3-1 3m6-3-1 3',
  snow: 'M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9M9 5l3 2 3-2M9 19l3-2 3 2M4 11l3-.5L7.5 7m9 10 .5-3.5 3-.5M4 13l3 .5.5 3.5m9-10 .5 3.5 3 .5',
  moon: 'M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z',
  arrow: 'M5 12h14m-6-6 6 6-6 6',
  back: 'm14 6-6 6 6 6',
  chevron: 'm9 5 7 7-7 7',
  down: 'm6 9 6 6 6-6',
  plus: 'M12 5v14M5 12h14',
  close: 'm6 6 12 12M6 18 18 6',
  menu: 'M4 6h16M4 12h16M4 18h16',
  search: 'm16 16 4 4',
  pin: 'M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z',
  compass: 'm16 8-2 6-6 2 2-6 6-2Z',
  clock: 'M12 7v5l3 2',
  check: 'm5 12 4 4L19 6',
  lock: 'M8 10V7a4 4 0 0 1 8 0',
  train: 'M5 11h14M12 3v8m-5 4h1m8 0h1M8 19l-2 3m10-3 2 3',
  plane: 'm22 2-7.5 20-4-8.5L2 9l20-7Zm0 0L10.5 13.5',
  users: 'M3 20v-2a6 6 0 0 1 12 0v2m1-15a3 3 0 0 1 0 6m1 3a5 5 0 0 1 4 5v1',
  heart: 'M20 5c-3-3-6-1-8 1-2-2-5-4-8-1-5 5 3 11 8 15 5-4 13-10 8-15Z',
  coffee: 'M4 8h12v7a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V8Zm12 1h2a3 3 0 1 1 0 6h-2M7 3v2m4-2v2M2 22h18',
  wallet: 'M20 7H5a2 2 0 0 1 0-4h13v4m2 0v14H5a2 2 0 0 1-2-2V5m17 7h-6v5h6',
  image: 'm3 18 6-6 4 4 3-3 5 5',
  layers: 'm12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5m-18 4 9 5 9-5',
  more: 'M4.5 12h1M11.5 12h1M18.5 12h1',
  sparkles: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Zm7 12 .8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15Z',
} as const
withDefaults(defineProps<{ name: keyof typeof paths; size?: number }>(), { size: 20 })
</script>

<template>
  <svg :width="size" :height="size" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <circle v-if="['globe', 'compass', 'clock', 'circle'].includes(name)" cx="12" cy="12" r="9" />
    <circle v-if="name === 'sun'" cx="12" cy="12" r="4" />
    <circle v-if="name === 'user'" cx="12" cy="7" r="4" />
    <circle v-if="name === 'users'" cx="9" cy="8" r="3" />
    <circle v-if="name === 'search'" cx="10.5" cy="10.5" r="6.5" />
    <circle v-if="name === 'pin'" cx="12" cy="10" r="2.3" />
    <rect v-if="name === 'bag'" x="5" y="6" width="14" height="15" rx="3" />
    <rect v-if="name === 'calendar'" x="3" y="5" width="18" height="16" rx="3" />
    <rect v-if="name === 'lock'" x="5" y="10" width="14" height="11" rx="2" />
    <rect v-if="name === 'train'" x="5" y="3" width="14" height="16" rx="4" />
    <rect v-if="name === 'image'" x="3" y="3" width="18" height="18" rx="3" />
    <circle v-if="name === 'image'" cx="8" cy="8" r="2" />
    <path :d="paths[name]" />
  </svg>
</template>

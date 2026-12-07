<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { t as tr } from '@/i18n'
import { getTravelMedia, safeImageUrl, type TravelMedia } from '@/utils/travelMedia'
import { getGooglePlaceMedia } from '@/utils/googlePlaceMedia'
import TravelIcon from './TravelIcon.vue'
const props = defineProps<{ name: string; image?: string | null; context?: string; source?: 'google'; destination?: string; lat?: number | null; lon?: number | null; food?: boolean }>()
const host = ref<HTMLElement>(), media = ref<TravelMedia | null>(null), loading = ref(true), failed = ref(false)
let observer: IntersectionObserver | undefined, visible = false, generation = 0
async function load() {
  if (!visible) return
  const current = ++generation
  media.value = null; failed.value = false; loading.value = true
  const provided = safeImageUrl(props.image)
  const result = props.source === 'google'
    ? await getGooglePlaceMedia({ name: props.name, destination: props.destination || '', lat: props.lat, lon: props.lon, food: props.food })
    : provided ? { url: provided, page: 'https://commons.wikimedia.org/wiki/Special:Search?search=' + encodeURIComponent(props.name), title: props.name } : await getTravelMedia(props.name)
  if (generation !== current) return
  media.value = result; loading.value = false
}
watch(() => [props.name, props.image, props.source, props.destination, props.lat, props.lon, props.food], load)
onMounted(() => {
  if (typeof IntersectionObserver === 'undefined') { visible = true; void load(); return }
  observer = new IntersectionObserver(entries => { if (entries.some(e => e.isIntersecting)) { visible = true; observer?.disconnect(); void load() } }, { rootMargin: '150px' })
  if (host.value) observer.observe(host.value)
})
onBeforeUnmount(() => { generation++; observer?.disconnect() })
</script>
<template>
  <figure ref="host" class="travel-photo">
    <img v-if="media&&!failed" :src="media.url" :alt="(media.source==='google' ? media.title : name) + (context ? ' · ' + context : '')" loading="lazy" @error="failed=true" />
    <div v-else class="photo-state"><TravelIcon name="image" :size="25" /><span>{{ loading ? tr('正在查找对应图片…', 'Finding a photo of this place…') : tr('对应图片暂不可用', 'A photo of this place is currently unavailable') }}</span></div>
    <figcaption v-if="media&&!failed"><span v-if="context">{{ context }} · </span><a :href="media.page" target="_blank" rel="noopener noreferrer">{{ media.source==='google' ? 'Google Maps · '+media.title+' ↗' : tr('图片与版权来源 ↗', 'Photo & copyright source ↗') }}</a><template v-for="author in media.authors" :key="author.url"> · <a :href="author.url" target="_blank" rel="noopener noreferrer">{{ author.name }}</a></template></figcaption>
  </figure>
</template>
<style scoped>
.travel-photo{margin:0;background:var(--tt-surface-soft);position:relative;overflow:hidden;min-height:160px;aspect-ratio:16/10}.travel-photo img{width:100%;height:100%;object-fit:cover;display:block}.photo-state{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;color:var(--tt-text-secondary);font-size:11px;padding:20px;text-align:center}figcaption{position:absolute;bottom:0;left:0;right:0;background:var(--tt-surface);color:var(--tt-text-secondary);padding:5px 9px;font-size:9px;line-height:1.5;opacity:.94}a{color:inherit}a:focus-visible{outline:2px solid var(--tt-primary)}
</style>

<script setup lang="ts">
import { t, locale, formatDate } from '@/i18n'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import TravelIcon from '@/components/common/TravelIcon.vue'
import type { CemsDestination, DestinationId } from '@/data/cems-destinations'

const props = defineProps<{ destinations: CemsDestination[]; selected: DestinationId }>()
const currentId = ref(props.selected)
const currentIndex = computed(() => Math.max(0, props.destinations.findIndex(d => d.id === currentId.value)))
const destination = computed(() => props.destinations[currentIndex.value])
const carousel = ref<HTMLElement | null>(null)
const autoplay = ref(true)
const hovered = ref(false)
const inView = ref(true)
const pageHidden = ref(false)
const canRotate = computed(() => autoplay.value && !hovered.value && inView.value && !pageHidden.value && props.destinations.length > 1)
let timer: ReturnType<typeof setInterval> | undefined
let observer: IntersectionObserver | undefined
let reducedMotion: MediaQueryList | undefined

watch(() => props.selected, id => { currentId.value = id })
function stopTimer() { if (timer !== undefined) clearInterval(timer); timer = undefined }
function advance(offset: number) {
  const count = props.destinations.length
  if (count) currentId.value = props.destinations[(currentIndex.value + offset + count) % count].id
}
function choose(id: DestinationId) { autoplay.value = false; currentId.value = id }
function step(offset: number) { autoplay.value = false; advance(offset) }
function pauseForFocus(event: FocusEvent) {
  // Focus entering the carousel stops automatic changes until the user presses Play.
  if (carousel.value?.contains(event.relatedTarget as Node | null)) return
  // Let the rotation button handle its own state, so focusing it cannot reverse a click.
  if (event.target instanceof HTMLElement && event.target.classList.contains('play-toggle')) return
  autoplay.value = false
}
function visibilityChanged() { pageHidden.value = document.hidden }
function motionChanged() { if (reducedMotion?.matches) autoplay.value = false }
function syncTimer() {
  stopTimer()
  if (canRotate.value) timer = setInterval(() => advance(1), 6000)
}
watch([canRotate, currentId], syncTimer, { flush: 'post' })
onMounted(() => {
  visibilityChanged()
  reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  motionChanged()
  reducedMotion.addEventListener('change', motionChanged)
  document.addEventListener('visibilitychange', visibilityChanged)
  if ('IntersectionObserver' in window) {
    observer = new IntersectionObserver(entries => { inView.value = entries[0]?.isIntersecting ?? false }, { threshold: 0.15 })
    if (carousel.value) observer.observe(carousel.value)
  }
  syncTimer()
})
onBeforeUnmount(() => {
  stopTimer()
  observer?.disconnect()
  reducedMotion?.removeEventListener('change', motionChanged)
  document.removeEventListener('visibilitychange', visibilityChanged)
})
</script>

<template>
  <section v-if="destination" ref="carousel" class="dispatch-story" :aria-label="t('目的地旅行灵感')" :aria-roledescription="t('轮播')"
    @mouseenter="hovered = true" @mouseleave="hovered = false" @focusin="pauseForFocus"
    @keydown.left.prevent="step(-1)" @keydown.right.prevent="step(1)">
    <div class="story-photo">
      <img v-for="d in destinations" :key="d.id" :src="d.image" :alt="d.id === destination.id ? t(d.imageAlt) : ''"
        :aria-hidden="d.id !== destination.id" :class="{ active: d.id === destination.id }"
        :fetchpriority="d.id === destination.id ? 'high' : 'low'" width="1000" height="640" />
      <span class="photo-place"><TravelIcon name="pin" :size="15" />{{ t(destination.name) }}<small v-if="locale==='zh-CN'">{{ destination.english }}</small></span>
    </div>
    <div class="story-copy">
      <div :key="destination.id" class="story-content" role="group" :aria-roledescription="t('幻灯片')" :aria-label="`${currentIndex + 1} / ${destinations.length} · ${t(destination.name)}`" :aria-live="autoplay ? 'off' : 'polite'">
        <h1>{{ t("先去一趟") }}<br />{{ t(destination.name) }}<span v-if="locale==='zh-CN'">。</span></h1>
        <p>{{ t(destination.description) }}</p>
        <RouterLink class="editorial-button gold" :to="'/destinations/' + destination.id">{{ t("打开这份旅行指南") }} <TravelIcon name="arrow" :size="17" /></RouterLink>
        <div class="story-source"><span class="source-avatar"><TravelIcon name="book" :size="16" /></span><span>{{ t(destination.source) }}<small>{{ t("从这里开始，写下自己的旅行") }}</small></span></div>
      </div>
      <div v-if="destinations.length > 1" class="carousel-controls">
        <div class="destination-switches" :aria-label="t('切换推荐目的地')">
          <button v-for="d in destinations" :key="d.id" type="button" :aria-label="locale==='zh-CN'?`展示${d.name}`:`Show ${t(d.name)}`" :aria-pressed="destination.id === d.id" @click="choose(d.id)"><span aria-hidden="true" />{{ t(d.name) }}</button>
        </div>
        <div class="carousel-playback">
          <span class="slide-count" aria-hidden="true">{{ String(currentIndex + 1).padStart(2, '0') }} <span>/ {{ String(destinations.length).padStart(2, '0') }}</span></span>
          <div class="playback-buttons">
            <button type="button" :aria-label="t('上一个目的地')" @click="step(-1)"><TravelIcon name="back" :size="17" /></button>
            <button type="button" class="play-toggle" :aria-label="autoplay ? t('暂停目的地轮播') : t('播放目的地轮播')" @click="autoplay = !autoplay">
              <svg aria-hidden="true" viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path v-if="autoplay" d="M7 5h3v14H7zm7 0h3v14h-3z" /><path v-else d="m8 5 11 7-11 7z" /></svg>
            </button>
            <button type="button" :aria-label="t('下一个目的地')" @click="step(1)"><TravelIcon name="chevron" :size="17" /></button>
          </div>
          <span class="playback-hint">{{ autoplay ? t('每 6 秒轮换 · 停留暂停') : t('已暂停 · 随心浏览') }}</span>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.dispatch-story{display:grid;grid-template-columns:1.4fr 1fr;min-height:450px;overflow:hidden;border-radius:3px;background:var(--tt-story)}
.story-photo{position:relative;min-width:0;min-height:450px;overflow:hidden}.story-photo>img{width:100%;height:100%;object-fit:cover;display:block;position:absolute;inset:0;opacity:0;transition:opacity .65s ease}.story-photo>img.active{opacity:1}.photo-place{position:absolute;left:24px;bottom:22px;background:rgb(16 31 58 / .72);color:#FFF;display:flex;align-items:center;gap:8px;padding:8px 11px;border-radius:5px;font-size:12px}.photo-place small{font-size:10px;color:#D8E1ED}
.story-copy{min-width:0;display:flex;flex-direction:column;justify-content:center;padding:36px 40px;color:var(--tt-story-text)}.story-content{animation:story-reveal .35s ease}.story-content h1{font-size:clamp(32px,3.4vw,48px);color:#FFF;line-height:1.48;font-weight:750;letter-spacing:-.03em;margin:0 0 20px}.story-content h1>span{color:#E4B964}.story-content>p{font-size:13px;line-height:1.95;margin:0 0 24px;color:#D9E1EE;max-width:32em;min-height:calc(1.95em * 4)}.story-content .editorial-button{font-size:12px}.story-source{margin-top:25px;display:flex;align-items:center;gap:10px;font-size:11px;color:#F6EDD9}.source-avatar{width:30px;height:30px;background:#F5EAD4;color:#16284B;border-radius:50%;display:grid;place-items:center;flex-shrink:0}.story-source small{display:block;font-size:9px;color:#CBD7E6;margin-top:4px}
.carousel-controls{margin-top:25px;padding-top:18px;border-top:1px solid rgb(255 255 255 / .16)}.destination-switches{display:flex;gap:16px;flex-wrap:wrap}.destination-switches button{display:inline-flex;align-items:center;gap:7px;border:0;padding:5px 0;min-height:32px;background:none;color:#C3CEE0;font:500 11px var(--tt-font-sans);cursor:pointer}.destination-switches button>span{width:5px;height:5px;border-radius:50%;background:currentColor;opacity:.5;transition:width .2s}.destination-switches button[aria-pressed=true]{color:#F2CB80}.destination-switches button[aria-pressed=true]>span{width:18px;border-radius:3px;opacity:1}.carousel-playback{display:flex;align-items:center;gap:13px;margin-top:10px}.slide-count{font:500 12px 'DM Sans',sans-serif;color:#F6EDD9;font-variant-numeric:tabular-nums;white-space:nowrap}.slide-count>span{color:#B8C6DB;font-size:10px;margin-left:3px}.playback-buttons{display:flex;gap:3px}.playback-buttons button{display:grid;place-items:center;width:32px;height:32px;border:1px solid rgb(255 255 255 / .25);border-radius:50%;background:transparent;color:#F6EDD9;cursor:pointer}.playback-buttons button:hover{background:rgb(255 255 255 / .1);border-color:#E4B964}.playback-hint{margin-left:auto;font-size:9px;color:#B8C6DB;white-space:nowrap}.carousel-controls button:focus-visible,.story-content a:focus-visible{outline:2px solid #F2CB80;outline-offset:4px}
@keyframes story-reveal{from{opacity:.55;transform:translateY(4px)}to{opacity:1;transform:none}}
@media(min-width:1600px){.dispatch-story,.story-photo{min-height:490px}}
@media(max-width:1100px){.story-copy{padding:30px}.story-content h1{font-size:36px}.story-content>p{font-size:12px}.playback-hint{display:none}}
@media(max-width:760px){.dispatch-story{grid-template-columns:1fr;min-height:0}.story-photo{min-height:230px;aspect-ratio:16/9}.story-copy{padding:28px}.story-content h1{font-size:34px;margin-bottom:14px;line-height:1.5}.story-content>p{font-size:12px;max-width:none;min-height:calc(1.95em * 3);margin-bottom:20px}.story-source{margin-top:20px}.photo-place{bottom:16px;left:16px;font-size:10px}.carousel-controls{margin-top:22px;padding-top:14px}.destination-switches{gap:23px}.destination-switches button{font-size:12px;min-height:40px}.playback-buttons button{width:40px;height:40px}.carousel-playback{margin-top:7px}.playback-hint{display:inline}}
@media(max-width:360px){.story-photo{min-height:205px}.story-copy{padding:24px}.story-content h1{font-size:29px}.destination-switches{gap:17px}.playback-hint{display:none}}
@media(prefers-reduced-motion:reduce){.story-photo>img,.destination-switches button>span{transition:none}.story-content{animation:none}}
</style>

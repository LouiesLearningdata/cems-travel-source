<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { t, formatNumber } from '@/i18n'
import { useAuthStore } from '@/stores/auth'
import { saveWelcomeRequest } from '@/utils/welcomeRequest'
import { localTest } from '@/utils/localTest'
import EmailAuthPanel from '@/components/auth/EmailAuthPanel.vue'
import SenseBrand from '@/components/common/SenseBrand.vue'
import ActionButton from '@/components/common/ActionButton.vue'
import TravelIcon from '@/components/common/TravelIcon.vue'
import { HERO_INTERVAL_MS, askChips, chapters, demoVideo, features, photos, ratingSummary, reviews, stages } from '@/components/welcome/welcomeCopy'

const brand = import.meta.env.BASE_URL + 'brand/'
const tr = (pair: readonly [string, string]) => t(pair[0], pair[1])
const auth = useAuthStore()
const router = useRouter()
const isolatedPreview = localTest.enabled && import.meta.env.VITE_LOCAL_PREVIEW === 'true'
const reduceMotion = ref(false)
const smooth = (): ScrollBehavior => (reduceMotion.value ? 'auto' : 'smooth')

/* ---------- Hero: auto-rotating photos ---------- */
const hero = ref<HTMLElement>()
const photoIndex = ref(0)
const holding = ref(false)
const heroVisible = ref(true)
const heroRunning = computed(() => !reduceMotion.value && !holding.value && heroVisible.value)
let heroTimer: ReturnType<typeof setTimeout> | undefined
/** Time left on the current photo, so a pause (touch, tab hidden, scrolled away) resumes where the progress bar stopped. */
let heroLeft = HERO_INTERVAL_MS
let heroStarted = 0
function showPhoto(i: number) { photoIndex.value = (i + photos.length) % photos.length }
function scheduleHero() {
  clearTimeout(heroTimer)
  if (!heroRunning.value) return
  heroStarted = Date.now()
  heroTimer = setTimeout(() => showPhoto(photoIndex.value + 1), heroLeft)
}
watch(photoIndex, () => { heroLeft = HERO_INTERVAL_MS; scheduleHero() })
watch(heroRunning, running => {
  if (running) scheduleHero()
  else { clearTimeout(heroTimer); if (heroStarted) heroLeft = Math.max(0, heroLeft - (Date.now() - heroStarted)); heroStarted = 0 }
})
let pointerStart: { x: number; y: number } | null = null
function heroDown(event: PointerEvent) { pointerStart = { x: event.clientX, y: event.clientY }; holding.value = true }
function heroUp(event: PointerEvent) {
  holding.value = false
  if (!pointerStart) return
  const dx = event.clientX - pointerStart.x, dy = event.clientY - pointerStart.y
  pointerStart = null
  if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) showPhoto(photoIndex.value + (dx < 0 ? 1 : -1))
}
function heroCancel() { holding.value = false; pointerStart = null }

/* ---------- Header and sticky CTA ---------- */
const pastHero = ref(false)
const finalVisible = ref(false)
const askVisible = ref(false)
const finalBand = ref<HTMLElement>()

/* ---------- Demo video ---------- */
const demo = ref<HTMLElement>()
const video = ref<HTMLVideoElement>()
const videoTime = ref(0)
const videoPlaying = ref(false)
const activeChapter = computed(() => chapters.reduce((found, chapter, i) => (videoTime.value >= chapter.at ? i : found), -1))
function playMuted() {
  const el = video.value
  if (!el) return
  el.muted = true
  void el.play().catch(() => { /* Autoplay can be refused; the play button stays visible. */ })
}
function seek(at: number) {
  const el = video.value
  if (!el) return
  el.currentTime = at
  void el.play().catch(() => {})
}
async function openVideo() {
  const el = video.value as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | undefined
  if (!el) return
  el.muted = false
  try {
    if (el.requestFullscreen) await el.requestFullscreen()
    else el.webkitEnterFullscreen?.()
  } catch { /* Full screen refused: keep playing inline with sound. */ }
  void el.play().catch(() => {})
}
function onFullscreenChange() { if (!document.fullscreenElement && video.value) video.value.muted = true }
async function watchDemo() {
  demo.value?.scrollIntoView({ behavior: smooth(), block: 'center' })
  const el = video.value
  if (!el) return
  el.currentTime = 0
  el.muted = true
  void el.play().catch(() => {})
}

/* ---------- Swipe tracks (features, stages, reviews) ---------- */
function useTrack() {
  const el = ref<HTMLElement>()
  const index = ref(0)
  const step = () => {
    const track = el.value, first = track?.children[0] as HTMLElement | undefined, second = track?.children[1] as HTMLElement | undefined
    return first && second ? second.offsetLeft - first.offsetLeft : track?.clientWidth || 1
  }
  function onScroll() { if (el.value) index.value = Math.round(el.value.scrollLeft / step()) }
  function go(i: number) {
    const count = el.value?.children.length ?? 0
    const next = Math.max(0, Math.min(count - 1, i))
    el.value?.scrollTo({ left: next * step(), behavior: smooth() })
    index.value = next
  }
  return { el, index, onScroll, go }
}
const featureTrack = useTrack()
const stageTrack = useTrack()
const reviewTrack = useTrack()

/* ---------- Ratings ---------- */
const summary = computed(() => ratingSummary(reviews))
const stars = (value: number) => '★★★★★'.slice(0, Math.round(value)) + '☆☆☆☆☆'.slice(0, 5 - Math.round(value))

/* ---------- Ask Sense ---------- */
const example = computed(() => t('我在圣加仑交换，周末想和两位朋友出去玩，每人 250 欧以内。', 'I’m on exchange in St. Gallen. A weekend away for 3 friends, under €250 each?'))
const ask = ref<HTMLElement>()
const promptBox = ref<HTMLTextAreaElement>()
const draft = ref('')
const typed = ref('')
const untouched = ref(true)
let typingTimer: ReturnType<typeof setInterval> | undefined
function finishExample() {
  clearInterval(typingTimer)
  if (untouched.value) draft.value = example.value
  untouched.value = false
}
function useChip(pair: readonly [string, string]) {
  clearInterval(typingTimer)
  untouched.value = false
  draft.value = tr(pair)
  promptBox.value?.focus()
}
function jumpToAsk() {
  ask.value?.scrollIntoView({ behavior: smooth(), block: 'center' })
  promptBox.value?.focus({ preventScroll: true })
}

/* ---------- Sign-in dialog ---------- */
const dialog = ref<HTMLDialogElement>()
const email = ref(false)
const busy = ref(false)
const error = ref('')
const redirect = ref('')
function startPlanning() {
  if (auth.isAuthed) void router.push('/home')
  else void router.push({ path: '/auth', query: { redirect: '/home' } })
}
async function plan(request: string) {
  if (!request.trim()) return
  error.value = ''
  try {
    redirect.value = saveWelcomeRequest(request.trim())
    if (auth.isAuthed) { await router.push(redirect.value); return }
    email.value = false
    dialog.value?.showModal()
  } catch {
    error.value = t('无法保存旅行请求。请允许此标签页使用存储后重试。', 'Allow storage in this tab and try again so Sense can keep your request.')
  }
}
async function googleLogin() {
  busy.value = true
  try { await auth.signInWithGoogle(redirect.value) }
  catch (cause) { error.value = cause instanceof Error ? cause.message : t('登录失败，请重试。', 'Sign-in failed. Please try again.') }
  finally { busy.value = false }
}
async function showEmail() {
  email.value = true
  await nextTick()
  dialog.value?.querySelector<HTMLInputElement>('input')?.focus()
}
function closeDialog() {
  dialog.value?.close()
  email.value = false
  error.value = ''
}
function onBackdrop(event: MouseEvent) {
  const bounds = dialog.value?.getBoundingClientRect()
  if (bounds && (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom)) closeDialog()
}
function windowTop() { window.scrollTo({ top: 0, behavior: smooth() }) }

/* ---------- Observers ---------- */
const observers: IntersectionObserver[] = []
function watchVisibility(target: HTMLElement | undefined, threshold: number, onChange: (visible: boolean) => void) {
  if (!target || !('IntersectionObserver' in window)) return
  const observer = new IntersectionObserver(entries => entries.forEach(entry => onChange(entry.isIntersecting)), { threshold })
  observer.observe(target)
  observers.push(observer)
}
const motionQuery = typeof window !== 'undefined' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null
function onMotionChange() { reduceMotion.value = !!motionQuery?.matches }
function onVisibilityChange() { heroVisible.value = !document.hidden && heroInView }
let heroInView = true

onMounted(() => {
  onMotionChange()
  motionQuery?.addEventListener('change', onMotionChange)
  document.addEventListener('visibilitychange', onVisibilityChange)
  document.addEventListener('fullscreenchange', onFullscreenChange)
  scheduleHero()
  watchVisibility(hero.value, 0.15, visible => { heroInView = visible; pastHero.value = !visible; onVisibilityChange() })
  watchVisibility(finalBand.value, 0.2, visible => { finalVisible.value = visible })
  watchVisibility(demo.value, 0.5, visible => {
    if (visible && !reduceMotion.value) playMuted()
    else if (!visible && video.value && !document.fullscreenElement) video.value.pause()
  })
  watchVisibility(ask.value, 0.15, visible => { askVisible.value = visible })
  watchVisibility(ask.value, 0.4, visible => {
    if (!visible || !untouched.value || reduceMotion.value || typingTimer) return
    typingTimer = setInterval(() => {
      typed.value = example.value.slice(0, typed.value.length + 2)
      if (typed.value === example.value) finishExample()
    }, 30)
  })
})
onBeforeUnmount(() => {
  observers.forEach(observer => observer.disconnect())
  clearTimeout(heroTimer)
  clearInterval(typingTimer)
  motionQuery?.removeEventListener('change', onMotionChange)
  document.removeEventListener('visibilitychange', onVisibilityChange)
  document.removeEventListener('fullscreenchange', onFullscreenChange)
})
</script>

<template>
  <div class="welcome">
    <header :class="{ solid: pastHero }">
      <button class="brand" :aria-label="t('回到顶部', 'Back to top')" @click="windowTop"><SenseBrand /></button>
      <RouterLink v-if="auth.isAuthed" class="sign-in" to="/home">{{ t('我的旅行', 'My trips') }}</RouterLink>
      <RouterLink v-else class="sign-in" :to="{ path: '/auth', query: { redirect: '/home' } }">{{ t('登录', 'Sign in') }}</RouterLink>
    </header>

    <section ref="hero" class="hero" :style="{ '--hero-interval': HERO_INTERVAL_MS + 'ms' }" :aria-label="t('精选旅行照片', 'Trip photos')" aria-roledescription="carousel" @pointerdown="heroDown" @pointerup="heroUp" @pointercancel="heroCancel" @pointerleave="heroCancel">
      <div class="slides">
        <img v-for="(item, i) in photos" :key="item[0]" :class="{ active: i === photoIndex, moving: heroRunning }" :src="brand + 'welcome-photos/' + item[0]" :alt="i === photoIndex ? t(item[1], item[2]) : ''" :fetchpriority="i === 0 ? 'high' : 'low'" decoding="async" draggable="false">
      </div>
      <div class="hero-scrim" aria-hidden="true" />
      <button class="edge prev" :aria-label="t('上一张照片', 'Previous photo')" @click="showPhoto(photoIndex - 1)" />
      <button class="edge next" :aria-label="t('下一张照片', 'Next photo')" @click="showPhoto(photoIndex + 1)" />
      <div class="hero-top">
        <div class="progress" role="group" :aria-label="t('选择照片', 'Choose a photo')">
          <button v-for="(item, i) in photos" :key="item[0]" :aria-label="t(item[1], item[2])" :aria-current="i === photoIndex ? 'true' : undefined" @click="showPhoto(i)">
            <span :key="photoIndex" :class="{ done: i < photoIndex, now: i === photoIndex, paused: !heroRunning }" />
          </button>
        </div>
        <p class="location" aria-live="polite"><TravelIcon name="pin" :size="13" />{{ t(photos[photoIndex][1], photos[photoIndex][2]) }}</p>
      </div>
      <div class="hero-copy">
        <h1>{{ t('和朋友一起计划，', 'Plan with your crew.') }}<br>{{ t('去看看新的风景。', 'Explore somewhere new.') }}</h1>
        <p class="sub">{{ t('Sense 围着你的课表安排小组旅行：每个人的路线、路上的天气，还有回来后的回忆录。', 'Sense plans group trips around your classes — routes for everyone, weather on the road, memories after.') }}</p>
        <div class="hero-actions">
          <button class="cta" @click="startPlanning">{{ t('免费开始规划', 'Start planning — free') }}</button>
          <button class="ghost" @click="watchDemo"><span class="play-dot" aria-hidden="true">▶</span>{{ t('看 50 秒演示', 'Watch the 50 s demo') }}</button>
        </div>
      </div>
      <span class="swipe-hint" aria-hidden="true">{{ t('左右滑动 ← →', 'swipe ← →') }}</span>
    </section>

    <main>
      <section ref="demo" class="demo" aria-labelledby="demo-title">
        <div class="demo-copy">
          <p class="eyebrow">{{ t('50 秒看懂', 'See it in 50 seconds') }}</p>
          <h2 id="demo-title">{{ t('从一张心愿单，到和朋友的一个周末。', 'From a bucket list to a weekend with friends.') }}</h2>
          <div class="chapters" role="group" :aria-label="t('跳到视频章节', 'Jump to a chapter')">
            <button v-for="(chapter, i) in chapters" :key="chapter.at" :aria-pressed="activeChapter === i" @click="seek(chapter.at)">{{ tr(chapter.label) }}</button>
          </div>
          <p class="note">{{ t('点章节可跳转 · 视频自带字幕 · 0:49', 'Chapters jump the video · captions on · 0:49') }}</p>
          <button class="cta" @click="jumpToAsk">{{ t('和朋友试试看', 'Try it with your crew') }}</button>
        </div>
        <div class="device">
          <video ref="video" :src="brand + demoVideo.src" :poster="brand + demoVideo.poster" muted loop playsinline preload="metadata" :aria-label="t('SenseTrip 演示视频', 'SenseTrip demo video')" @timeupdate="videoTime = ($event.target as HTMLVideoElement).currentTime" @play="videoPlaying = true" @pause="videoPlaying = false" />
          <button class="open-video" :class="{ playing: videoPlaying }" :aria-label="t('全屏有声播放', 'Play full screen with sound')" @click="openVideo"><span aria-hidden="true">▶</span></button>
        </div>
      </section>

      <section class="features" aria-labelledby="features-title">
        <div class="section-head">
          <h2 id="features-title">{{ t('一个规划工具，照顾整个小队。', 'One planner for the whole crew.') }}</h2>
          <div class="arrows">
            <button :disabled="featureTrack.index.value === 0" :aria-label="t('上一张', 'Previous')" @click="featureTrack.go(featureTrack.index.value - 1)">‹</button>
            <button :disabled="featureTrack.index.value >= features.length - 1" :aria-label="t('下一张', 'Next')" @click="featureTrack.go(featureTrack.index.value + 1)">›</button>
          </div>
        </div>
        <div :ref="el => (featureTrack.el.value = el as HTMLElement)" class="track feature-track" @scroll.passive="featureTrack.onScroll">
          <article v-for="(item, i) in features" :key="item.title[1]" class="photo-card">
            <img :src="brand + item.image" alt="" loading="lazy">
            <span class="number">{{ String(i + 1).padStart(2, '0') }}</span>
            <div><h3>{{ tr(item.title) }}</h3><p>{{ tr(item.copy) }}</p></div>
          </article>
        </div>
        <div class="pager">
          <div class="dots"><button v-for="(item, i) in features" :key="item.title[1]" :aria-label="tr(item.title)" :aria-current="featureTrack.index.value === i ? 'true' : undefined" @click="featureTrack.go(i)" /></div>
          <span class="count">{{ featureTrack.index.value + 1 }} / {{ features.length }}</span>
        </div>
      </section>

      <section class="stages" aria-labelledby="stages-title">
        <h2 id="stages-title">{{ t('出发前、路上、回来后。', 'Before, during and after.') }}</h2>
        <div class="segments" role="group" :aria-label="t('旅行的三个阶段', 'Three parts of a trip')">
          <button v-for="(item, i) in stages" :key="item.name[1]" :aria-pressed="stageTrack.index.value === i" @click="stageTrack.go(i)">{{ tr(item.name) }}</button>
        </div>
        <div :ref="el => (stageTrack.el.value = el as HTMLElement)" class="track stage-track" @scroll.passive="stageTrack.onScroll">
          <article v-for="item in stages" :key="item.name[1]" class="photo-card wide">
            <img :src="brand + item.image" alt="" loading="lazy">
            <div><h3>{{ tr(item.title) }}</h3><p>{{ tr(item.copy) }}</p></div>
          </article>
        </div>
        <div class="dots center"><button v-for="(item, i) in stages" :key="item.name[1]" :aria-label="tr(item.name)" :aria-current="stageTrack.index.value === i ? 'true' : undefined" @click="stageTrack.go(i)" /></div>
      </section>

      <section ref="ask" class="ask" aria-labelledby="ask-title">
        <h2 id="ask-title"><span aria-hidden="true">✦</span> {{ t('问问 Sense', 'Ask Sense') }}</h2>
        <p class="ask-sub">{{ t('先试一句，第一条回答不用注册。', 'Try it — no account needed for the first answer.') }}</p>
        <form class="prompt" @submit.prevent="plan(untouched ? example : draft)">
          <label class="sr-only" for="welcome-draft">{{ t('试着问一句', 'Try a prompt') }}</label>
          <textarea id="welcome-draft" ref="promptBox" v-model="draft" maxlength="2000" rows="3" :placeholder="untouched ? typed : ''" @focus="finishExample" />
          <button class="send" :disabled="!untouched && !draft.trim()" :aria-label="t('发送给 Sense', 'Send to Sense')"><TravelIcon name="arrow" :size="18" /></button>
        </form>
        <div class="chips"><button v-for="chip in askChips" :key="chip[1]" type="button" @click="useChip(chip)">{{ tr(chip) }}</button></div>
        <p v-if="error && !dialog?.open" class="error" role="alert">{{ error }}</p>
      </section>

      <section class="reviews" aria-labelledby="reviews-title">
        <h2 id="reviews-title">{{ summary ? t('交换生的评分', 'Rated by exchange students') : t('交换生手记', 'Notes from exchange students') }}</h2>
        <div v-if="summary" class="score">
          <div class="score-main">
            <strong>{{ formatNumber(summary.average, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) }}</strong>
            <span class="stars" :aria-label="t(`${summary.average.toFixed(1)} 星（满分 5 星）`, `${summary.average.toFixed(1)} out of 5 stars`)">{{ stars(summary.average) }}</span>
            <small>{{ t(`${summary.total} 条评分`, `${summary.total} ${summary.total === 1 ? 'rating' : 'ratings'}`) }}</small>
          </div>
          <ul class="bars" :aria-label="t('评分分布', 'Rating breakdown')">
            <li v-for="row in summary.counts" :key="row.star"><span>{{ row.star }}</span><i><b :style="{ width: (row.count / summary.total) * 100 + '%' }" /></i><small>{{ row.count }}</small></li>
          </ul>
        </div>
        <div :ref="el => (reviewTrack.el.value = el as HTMLElement)" class="track review-track" @scroll.passive="reviewTrack.onScroll">
          <figure v-for="person in reviews" :key="person.name">
            <span v-if="person.rating" class="stars" :aria-label="t(`${person.rating} 星`, `${person.rating} out of 5 stars`)">{{ stars(person.rating) }}</span>
            <blockquote>“{{ tr(person.quote) }}”</blockquote>
            <figcaption><b aria-hidden="true">{{ person.name[0] }}</b><span><strong>{{ person.name }}</strong><small>{{ tr(person.school) }}</small></span></figcaption>
          </figure>
        </div>
      </section>
    </main>

    <section ref="finalBand" class="final" aria-labelledby="final-title">
      <img :src="brand + 'welcome-photos/val-di-funes.jpg'" alt="" loading="lazy">
      <div>
        <h2 id="final-title">{{ t('下一个周末，从一句话开始。', 'Your next weekend starts with one message.') }}</h2>
        <button class="cta" @click="startPlanning">{{ t('开始规划', 'Start planning') }}</button>
      </div>
    </section>

    <Transition name="rise">
      <div v-if="pastHero && !finalVisible && !askVisible" class="sticky-cta">
        <SenseBrand />
        <button class="cta" @click="startPlanning">{{ t('开始规划', 'Start planning') }}</button>
      </div>
    </Transition>

    <dialog ref="dialog" class="dialog" :aria-label="t('登录', 'Sign in')" @cancel.prevent="closeDialog" @click.self="onBackdrop">
      <button class="close" :aria-label="t('关闭', 'Close')" @click="closeDialog"><TravelIcon name="close" :size="18" /></button>
      <EmailAuthPanel v-if="email" :redirect-to="redirect" />
      <template v-else>
        <SenseBrand variant="logo" class="dialog-logo" />
        <h2>{{ t('登录，和朋友一起规划。', 'Sign in to plan with your friends.') }}</h2>
        <ActionButton class="method" variant="ink" :loading="busy" :busy-label="t('正在前往 Google…', 'Opening Google…')" @click="googleLogin"><span class="google-mark" aria-hidden="true"><svg viewBox="0 0 48 48" width="18" height="18"><path fill="#4285F4" d="M43.61 24.46c0-1.36-.12-2.66-.35-3.92H24v7.42h11a9.4 9.4 0 0 1-4.08 6.17v5.13h6.6c3.87-3.56 6.09-8.8 6.09-14.8Z"/><path fill="#34A853" d="M24 44c5.5 0 10.1-1.82 13.46-4.94l-6.6-5.13c-1.83 1.23-4.17 1.98-6.86 1.98-5.3 0-9.8-3.58-11.4-8.4H5.8v5.3A20 20 0 0 0 24 44Z"/><path fill="#FBBC05" d="M12.6 27.5a12 12 0 0 1 0-7V15.2H5.8a20 20 0 0 0 0 17.6l6.8-5.3Z"/><path fill="#EA4335" d="M24 12.09c3 0 5.68 1.03 7.8 3.04l5.85-5.85A19.6 19.6 0 0 0 24 4 20 20 0 0 0 5.8 15.2l6.8 5.3c1.6-4.83 6.1-8.4 11.4-8.4Z"/></svg></span>{{ t('使用 Google 继续', 'Continue with Google') }}</ActionButton>
        <button class="method email" :disabled="busy" @click="showEmail"><TravelIcon name="mail" :size="18" />{{ t('使用邮箱继续', 'Continue with email') }}</button>
      </template>
      <RouterLink v-if="isolatedPreview" class="local" :to="{ path: '/auth', query: { redirect } }">{{ t('本地测试登录', 'Local test sign-in') }}</RouterLink>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
    </dialog>
  </div>
</template>
<style scoped src="./welcome.css"></style>

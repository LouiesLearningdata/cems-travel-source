<script setup lang="ts">
import { nextTick, ref, watchEffect } from 'vue'
import { locale, t } from '@/i18n'
import TravelIcon from '@/components/common/TravelIcon.vue'
import WelcomePosterDemo from './WelcomePosterDemo.vue'

const stages = [
  { id: 'plan', label: ['和 Agent 规划', 'Plan with the Agent'], icon: 'message' },
  { id: 'weather', label: ['查天气并改线', 'Check weather and reroute'], icon: 'rain' },
  { id: 'poster', label: ['生成旅行海报', 'Make a trip poster'], icon: 'image' },
] as const
const chapters = [
  { at: 0, label: ['告诉 Agent 约束', 'Tell the Agent what you need'], detail: ['出发城市、日期和预算', 'Starting cities, dates and budget'] },
  { at: 8, label: ['对齐三人的交通', 'Coordinate travel for three people'], detail: ['比较巴士、航班和火车，到苏黎世会合', 'Compare buses, flights and trains so everyone can meet in Zurich'] },
  { at: 21, label: ['生成五天行程', 'Build a five-day itinerary'], detail: ['把集合方式和每日路线放进同一份计划', 'Put the meeting arrangements and daily routes in one plan'] },
] as const
const base = `${import.meta.env.BASE_URL}brand/swiss-demo/`

type Stage = (typeof stages)[number]['id']
const active = ref<Stage>('plan')
const video = ref<HTMLVideoElement>()
const captions = ref<HTMLTrackElement>()
const hasOpenedPoster = ref(false)
const showHourlyCheck = ref(false)

watchEffect(() => {
  const mode = locale.value === 'zh-CN' ? 'showing' : 'disabled'
  if (captions.value) captions.value.track.mode = mode
})

async function openStage(stage: Stage, focus = false) {
  video.value?.pause()
  active.value = stage
  if (stage === 'poster') hasOpenedPoster.value = true
  if (focus) {
    await nextTick()
    document.getElementById(`welcome-tab-${stage}`)?.focus()
  }
}

function moveTab(event: KeyboardEvent, index: number) {
  const last = stages.length - 1
  const next = { ArrowLeft: (index + last) % stages.length, ArrowRight: (index + 1) % stages.length, Home: 0, End: last }
  if (!Object.hasOwn(next, event.key)) return
  event.preventDefault()
  void openStage(stages[next[event.key as keyof typeof next]].id, true)
}

async function playAt(seconds: number) {
  if (!video.value) return
  video.value.currentTime = seconds
  try {
    await video.value.play()
  } catch {
    video.value.focus()
  }
}
</script>

<template>
  <section class="welcome-demo" aria-labelledby="demo-heading">
    <header class="demo-heading">
      <p class="section-label"><span />{{ t('瑞士实走案例', 'A real trip to Switzerland') }}</p>
      <h2 id="demo-heading">{{ t('一趟旅行，Agent 怎么帮忙？', 'How does the Agent help along the way?') }}</h2>
    </header>

    <div class="demo-canvas">
      <div class="demo-tabs" role="tablist" :aria-label="t('旅行示例阶段', 'Trip demo stages')">
        <button v-for="(stage, index) in stages" :id="`welcome-tab-${stage.id}`" :key="stage.id" type="button" role="tab"
          :aria-selected="active === stage.id" :aria-controls="`welcome-panel-${stage.id}`" :tabindex="active === stage.id ? 0 : -1"
          @click="openStage(stage.id)" @keydown="moveTab($event, index)">
          <TravelIcon :name="stage.icon" :size="19" /><span>{{ t(stage.label[0], stage.label[1]) }}</span>
        </button>
      </div>

      <section v-show="active === 'plan'" id="welcome-panel-plan" class="demo-panel plan-panel" role="tabpanel" aria-labelledby="welcome-tab-plan" tabindex="0">
        <video ref="video" class="planning-video" :poster="base + 'planning-cover.jpg'" controls playsinline preload="metadata"
          width="1280" height="720" :aria-label="t('通过对话规划瑞士五天旅行的视频', 'Video of planning a five-day Swiss trip with the Agent')">
          <source :src="base + 'agent-planning.mp4'" type="video/mp4" />
          <track ref="captions" kind="captions" srclang="zh" :label="t('简体中文', 'Simplified Chinese')" :src="base + 'agent-planning.zh.vtt'" :default="locale === 'zh-CN'" />
          {{ t('当前浏览器无法播放视频。', 'Your browser cannot play this video.') }}
        </video>
        <div class="plan-copy">
          <h3>{{ t('三座出发城市，一份共同计划', 'Three cities. One shared plan.') }}</h3>
          <p>{{ t('一起看从提出需求、对齐会合时间，到排出瑞士五天行程的过程。', 'Watch the group share what they need and see how the Agent finds a time for everyone to meet and plans five days in Switzerland.') }}</p>
          <ul class="chapters" :aria-label="t('视频章节', 'Video chapters')">
            <li v-for="chapter in chapters" :key="chapter.at">
              <button type="button" @click="playAt(chapter.at)"><TravelIcon name="chevron" :size="15" /><span><strong>{{ t(chapter.label[0], chapter.label[1]) }}</strong><small>{{ t(chapter.detail[0], chapter.detail[1]) }}</small></span></button>
            </li>
          </ul>
        </div>
        <slot name="planning-example" />
      </section>

      <section v-show="active === 'weather'" id="welcome-panel-weather" class="demo-panel weather-panel" role="tabpanel" aria-labelledby="welcome-tab-weather" tabindex="0">
        <div class="weather-copy">
          <p class="panel-kicker">{{ t('10 月 9 日晚 · Agent 检查次日行程', 'Evening of October 9 · The Agent reviews the next day’s plans') }}</p>
          <h3>{{ t('发现原目的地有雨，提前找备选', 'Rain in the forecast? Find a backup before you go') }}</h3>
          <p>{{ t('Agent 检查次日安排时，发现因特拉肯的户外行程可能遇雨，于是主动查询同一天的采尔马特预报。', 'The Agent checks the next day’s plans and sees that rain could affect the outdoor activities near Interlaken. It looks up the forecast for Zermatt on the same day to see if conditions will be better there.') }}</p>
          <dl class="forecast-comparison">
            <div class="forecast risk"><dt>{{ t('原定 · 因特拉肯 / 哈德昆', 'Original · Interlaken / Harder Kulm') }}</dt><dd><strong>5.1 <small>mm</small></strong><span>{{ t('预报降水 · 日照约 2.4 小时', 'Forecast rain · about 2.4 h of sun') }}</span></dd></div>
            <div class="forecast alternative"><dt>{{ t('备选 · 采尔马特', 'Alternative · Zermatt') }}</dt><dd><strong>0.2 <small>mm</small></strong><span>{{ t('预报降水 · 日照约 7.9 小时', 'Forecast rain · about 7.9 h of sun') }}</span></dd></div>
          </dl>
          <p class="forecast-source">{{ t('10 月 10 日存档预报 · 数据来自案例回放', 'Archived October 10 forecast from the trip replay') }}</p>
          <div class="reroute">
            <span>{{ t('团队确认后的路线', 'Route confirmed by the group') }}</span>
            <strong>{{ t('因特拉肯 → 采尔马特 → 苏内加', 'Interlaken → Zermatt → Sunnegga') }}</strong>
            <p>{{ t('改乘火车去采尔马特，下午走苏内加，傍晚拍马特洪峰。', 'Take the train to Zermatt, hike around Sunnegga in the afternoon, then photograph the Matterhorn in the evening.') }}</p>
          </div>
          <button type="button" class="demo-button primary" :aria-expanded="showHourlyCheck" aria-controls="welcome-hourly-check" @click="showHourlyCheck = !showHourlyCheck">
            {{ showHourlyCheck ? t('收起逐时复查', 'Hide the hourly check') : t('看 Agent 怎么复查', 'See the Agent’s follow-up check') }}<TravelIcon :name="showHourlyCheck ? 'back' : 'arrow'" :size="16" />
          </button>
          <p v-show="showHourlyCheck" id="welcome-hourly-check" class="hourly-check">{{ t('到达后，Agent 在 12:30 重新查询逐时预报。16:00 中层云量预报开始下降，19:00–20:00 的中高层云量预报均为 0%，因此把傍晚留给拍摄。', 'After arrival, the Agent refreshed the hourly forecast at 12:30. Mid-level cloud cover was forecast to drop at 16:00, with no mid- or high-level cloud forecast from 19:00 to 20:00, so the group kept the evening for photos.') }}</p>
        </div>
        <figure class="weather-photo">
          <img :src="base + 'matterhorn-evening.jpg'" :alt="t('采尔马特暮色中的马特洪峰与镇上灯光', 'The Matterhorn above Zermatt at dusk')" width="750" height="1000" loading="lazy" decoding="async" />
          <figcaption>{{ t('改线后的实拍 · 采尔马特傍晚', 'After the reroute · an evening in Zermatt') }}</figcaption>
        </figure>
      </section>

      <section v-show="active === 'poster'" id="welcome-panel-poster" class="demo-panel poster-panel" role="tabpanel" aria-labelledby="welcome-tab-poster" tabindex="0">
        <WelcomePosterDemo v-if="hasOpenedPoster" />
      </section>
    </div>
  </section>
</template>

<style scoped>
.welcome-demo { margin-top: clamp(58px,8vw,105px); scroll-margin-top: 24px; }
.welcome-demo:focus { outline: none; }
.demo-heading { margin-bottom: 22px; }
.section-label { display: flex; align-items: center; gap: 10px; margin: 0 0 11px; color: var(--tt-accent-ink); font-size: .8rem; font-weight: 750; }
.section-label span { width: 22px; height: 1px; background: currentColor; }
.demo-heading h2 { margin: 0; font: 600 clamp(2rem,4.4vw,3.78rem)/1.12 var(--welcome-display); letter-spacing: -.04em; }
.demo-canvas { border: 1px solid var(--tt-border); border-radius: 12px; background: var(--tt-surface); }
.demo-tabs { display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); gap: 5px; padding: 8px; border-bottom: 1px solid var(--tt-border); }
.demo-tabs button { display: flex; align-items: center; justify-content: center; gap: 8px; min-height: 47px; padding: 7px 6px; border: 0; border-radius: 6px; background: transparent; color: var(--tt-ink-soft); font-size: .88rem; font-weight: 700; line-height: 1.25; cursor: pointer; }
.demo-tabs button svg { flex-shrink: 0; }
.demo-tabs button:hover { background: var(--tt-surface-soft); }
.demo-tabs button[aria-selected='true'] { background: var(--tt-accent-light); color: var(--tt-ink); }
.demo-panel { min-width: 0; padding: clamp(12px,2.6vw,32px); }
.demo-panel:focus { outline-offset: -4px; }
.plan-panel,.weather-panel { display: grid; align-items: center; gap: clamp(13px,3vw,38px); }
.plan-panel { grid-template-columns: minmax(0,1.64fr) minmax(0,1fr); }
.planning-video { display: block; width: 100%; height: auto; aspect-ratio: 16 / 9; border-radius: 7px; background: #17263a; }
.plan-copy h3,.weather-copy h3 { margin: 0; font: 650 clamp(1.4rem,2.65vw,2.15rem)/1.23 var(--welcome-display); letter-spacing: -.02em; }
.plan-copy p,.weather-copy > p,.reroute p { color: var(--tt-text-secondary); font-size: .89rem; line-height: 1.6; }
.plan-copy p,.weather-copy > p { margin: 8px 0 14px; }
.chapters { list-style: none; margin: 0; padding: 0; }
.chapters li { border-top: 1px solid var(--tt-border); }
.chapters button { display: flex; align-items: center; gap: 7px; width: 100%; min-height: 45px; padding: 6px 5px; border: 0; background: transparent; color: var(--tt-ink); text-align: left; cursor: pointer; }
.chapters button:hover { background: var(--tt-surface-soft); }
.chapters svg { flex-shrink: 0; color: var(--tt-accent-ink); }
.chapters strong,.chapters small { display: block; }
.chapters strong { font-size: .87rem; }
.chapters small { color: var(--tt-text-secondary); font-size: .76rem; }
.weather-panel { grid-template-columns: minmax(0,1.34fr) minmax(0,1fr); }
.weather-copy > .panel-kicker { margin: 0 0 6px; color: var(--tt-info); font-size: .78rem; font-weight: 750; }
.forecast-comparison { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 8px; margin: 0; }
.forecast { padding: 11px; border-radius: 6px; }
.forecast.risk { color: var(--tt-danger); background: var(--tt-danger-bg); }
.forecast.alternative { color: var(--tt-success); background: var(--tt-success-bg); }
.forecast dt { font-size: .79rem; font-weight: 750; line-height: 1.35; }
.forecast dd { margin: 4px 0 0; }
.forecast strong { display: block; font-size: clamp(1.3rem,2.5vw,1.85rem); line-height: 1.1; }
.forecast strong small,.forecast span { font-size: .74rem; }
.forecast span { display: block; margin-top: 5px; line-height: 1.35; }
.weather-copy > .forecast-source { margin: 6px 0 11px; font-size: .73rem; }
.demo-button { display: inline-flex; align-items: center; justify-content: center; gap: 7px; min-height: 42px; padding: 8px 11px; border: 0; border-radius: 5px; font-size: .85rem; font-weight: 750; cursor: pointer; }
.demo-button.primary { color: var(--tt-on-primary); background: var(--tt-primary); }
.demo-button.primary:hover { background: var(--tt-primary-hover); }
.reroute { margin: 10px 0 11px; padding: 9px 11px; border-left: 3px solid var(--tt-accent); background: var(--tt-surface-soft); font-size: .9rem; }
.reroute span { display: block; color: var(--tt-text-secondary); font-size: .73rem; }
.reroute p { margin: 3px 0 0; font-size: .81rem; }
.weather-copy > .hourly-check { margin: 8px 0 0; font-size: .78rem; }
.weather-photo { position: relative; display: flex; align-items: end; isolation: isolate; min-height: 320px; aspect-ratio: 5 / 4; margin: 0; padding: 11px; overflow: hidden; border-radius: 7px; background: #203548; color: #fffdf5; }
.weather-photo img,.weather-photo::after { position: absolute; inset: 0; width: 100%; height: 100%; }
.weather-photo img { z-index: -2; object-fit: cover; object-position: 50% 18%; }
.weather-photo::after { content: ''; z-index: -1; background: linear-gradient(0deg,#142236c9,transparent 36%); }
.weather-photo figcaption { font-size: .8rem; font-weight: 700; }
@media (max-width: 810px) {
  .plan-panel,.weather-panel { grid-template-columns: minmax(0,1fr); }
  .weather-photo { min-height: 0; max-height: 255px; aspect-ratio: 16 / 9; }
}
@media (max-width: 430px) {
  .demo-heading h2 { font-size: clamp(1.75rem,8vw,2.2rem); }
  .demo-tabs { padding: 5px; }
  .demo-tabs button { gap: 4px; padding: 6px 3px; font-size: .73rem; }
  .demo-tabs button svg { width: 14px; }
}
</style>

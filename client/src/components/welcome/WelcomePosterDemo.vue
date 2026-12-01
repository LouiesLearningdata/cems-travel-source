<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { locale, t } from '@/i18n'
import TravelIcon from '@/components/common/TravelIcon.vue'
import { swissJourney, swissPlaces } from './swissJourney'

const base = `${import.meta.env.BASE_URL}brand/swiss-demo/`
const samplePhotos = ['matterhorn-clear.jpg', 'sunnegga-fog.jpg', 'matterhorn-evening.jpg'].map(name => base + name)
const sampleDayIndex = 2
const sampleDay = swissJourney[sampleDayIndex]
const sampleStops = [...new Set(sampleDay.stops.map(stop => stop.place))]
const files = ref<File[]>([])
const reflection = ref('')
const preview = ref('')
const previewIsCustom = ref(false)
const errors = {
  count: ['请一次选择 3–5 张照片。', 'Choose 3 to 5 photos at once.'],
  size: ['每张照片最多 10 MB。', 'Each photo must be 10 MB or smaller.'],
  image: ['有照片无法读取。请尝试 JPG、PNG 或 WebP 格式后重试。', 'A photo could not be read. Try JPG, PNG or WebP files.'],
} as const
const error = ref<keyof typeof errors>()
const busy = ref(false)
const dayLabel = computed(() => t(`第 ${sampleDayIndex + 1} 天 / 共 ${swissJourney.length} 天`, `Day ${sampleDayIndex + 1} of ${swissJourney.length}`))
const dateLabel = computed(() => new Intl.DateTimeFormat(locale.value, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(sampleDay.date)))
const routeText = computed(() => sampleStops.map(place => {
  const [chinese, english] = swissPlaces[place].name
  return t(chinese, english)
}).join(' → '))
const sampleReflection = computed(() => t('刚到苏内加时，山被雾挡住了。我们继续往上走，穿过云层后，终于看见了马特洪峰。', 'The mountains were hidden in fog when we reached Sunnegga. We kept walking, climbed above the clouds and finally saw the Matterhorn.'))
const photoCount = computed(() => files.value.length || samplePhotos.length)
type PosterDraft = { photos: readonly (File | string)[]; reflection: string }
let lastPosterDraft: PosterDraft | undefined
let active = true

function choosePhotos(event: Event) {
  const input = event.target as HTMLInputElement
  const selected = Array.from(input.files ?? [])
  input.value = ''
  if (!selected.length) return
  error.value = undefined
  if (selected.length < 3 || selected.length > 5) {
    error.value = 'count'
    return
  }
  if (selected.some(file => file.size > 10 * 1024 * 1024)) {
    error.value = 'size'
    return
  }
  files.value = selected
}

async function decodePhoto(source: File | string) {
  const image = new Image()
  const sourceUrl = typeof source === 'string' ? source : URL.createObjectURL(source)
  image.src = sourceUrl
  try {
    await image.decode()
    return image
  } finally {
    if (typeof source !== 'string') URL.revokeObjectURL(sourceUrl)
  }
}

function drawPhoto(context: CanvasRenderingContext2D, image: HTMLImageElement, x: number, y: number, width: number, height: number) {
  const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight)
  const cropWidth = width / scale
  const cropHeight = height / scale
  context.drawImage(image, (image.naturalWidth - cropWidth) / 2, (image.naturalHeight - cropHeight) * .38, cropWidth, cropHeight, x, y, width, height)
}

function drawReflection(context: CanvasRenderingContext2D, text: string) {
  const units = text.match(/\p{Script=Han}|[^\S\r\n]+|[^\s\p{Script=Han}]+/gu) ?? []
  let line = ''
  let row = 0
  for (const unit of units) {
    if (context.measureText(line + unit).width > 945 && line) {
      context.fillText(line.trim(), 64, 1119 + row++ * 38, 945)
      line = unit.trimStart()
    } else {
      line += unit
    }
  }
  if (line) context.fillText(line.trim(), 64, 1119 + row * 38, 945)
}

function generatePoster() {
  error.value = undefined
  return renderPoster({ photos: files.value.length ? files.value : samplePhotos, reflection: reflection.value.trim() })
}

async function renderPoster(draft: PosterDraft) {
  if (busy.value) return
  busy.value = true
  let renderedLocale: typeof locale.value | undefined
  try {
    const photos = await Promise.all(draft.photos.map(decodePhoto))
    await document.fonts.ready
    if (!active) return
    const drawLocale = locale.value
    const canvas = document.createElement('canvas')
    canvas.width = 1080
    canvas.height = 1350
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Canvas unavailable')
    const sans = '"DM Sans", "Noto Sans SC", "PingFang SC", sans-serif'
    context.fillStyle = '#f7f2e7'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.fillStyle = '#73562c'
    context.font = `750 25px ${sans}`
    context.fillText(t('瑞士旅行手记', 'SWISS TRAVEL JOURNAL'), 64, 77)
    context.textAlign = 'right'
    context.fillText(`${dayLabel.value}  ·  ${dateLabel.value}`, 1016, 77)
    context.textAlign = 'left'
    context.fillStyle = '#16284b'
    context.font = '650 71px Georgia, "Songti SC", "Noto Sans SC", serif'
    context.fillText(t('在云层之上', 'Above the clouds'), 64, 169, 952)
    context.font = `650 27px ${sans}`
    context.fillText(routeText.value, 64, 222, 952)
    drawPhoto(context, photos[0], 64, 255, 952, 445)
    const columns = photos.length - 1
    const width = (952 - (columns - 1) * 12) / columns
    photos.slice(1).forEach((photo, index) => drawPhoto(context, photo, 64 + index * (width + 12), 712, width, 280))
    context.fillStyle = '#c3a773'
    context.fillRect(64, 1020, 952, 2)
    context.fillStyle = '#73562c'
    context.font = `750 24px ${sans}`
    context.fillText(t('沿途感想', 'TRIP REFLECTION'), 64, 1065)
    context.fillStyle = '#16284b'
    context.font = `500 31px ${sans}`
    drawReflection(context, (draft.reflection || sampleReflection.value).replace(/\s+/g, ' '))
    context.fillStyle = '#73562c'
    context.font = `750 22px ${sans}`
    context.fillText('CEMS TRAVEL', 64, 1306)
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(result => result ? resolve(result) : reject(new Error('Export failed')), 'image/png')
    })
    if (!active) return
    renderedLocale = drawLocale
    if (preview.value) URL.revokeObjectURL(preview.value)
    preview.value = URL.createObjectURL(blob)
    previewIsCustom.value = typeof draft.photos[0] !== 'string'
    lastPosterDraft = draft
  } catch {
    error.value = 'image'
  } finally {
    busy.value = false
    if (active && renderedLocale && renderedLocale !== locale.value) void renderPoster(draft)
  }
}

watch(locale, () => {
  if (lastPosterDraft) void renderPoster(lastPosterDraft)
})
onMounted(generatePoster)
onBeforeUnmount(() => {
  active = false
  if (preview.value) URL.revokeObjectURL(preview.value)
})
</script>

<template>
  <div class="journal-demo">
    <div class="journal-form">
      <h3>{{ t('选 3–5 张照片，生成旅行海报', 'Make a trip poster with 3–5 photos') }}</h3>
      <p>{{ t('把当天走到哪里、当时的感想和实拍照片放进同一张海报。这里已载入瑞士案例的第三天。', 'Put the places you visited, your reflections and your photos on one poster. The demo comes with day three of the Switzerland trip loaded.') }}</p>
      <div class="journal-context">
        <p><TravelIcon name="calendar" :size="17" /><strong>{{ dayLabel }} · {{ dateLabel }}</strong></p>
        <p>{{ routeText }}</p>
        <label class="reflection-label" for="welcome-journal-reflection">{{ t('沿途感想', 'Trip reflection') }}</label>
        <textarea id="welcome-journal-reflection" v-model="reflection" rows="2" maxlength="140" :placeholder="sampleReflection" />
      </div>

      <div class="photo-input-row">
        <label class="photo-picker"><TravelIcon name="plus" :size="16" />{{ t('选择 3–5 张照片', 'Choose 3–5 photos') }}<input type="file" multiple :disabled="busy" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif" @change="choosePhotos" /></label>
        <span>{{ files.length ? t(`已选 ${photoCount} 张`, `${photoCount} photos selected`) : t('已载入 3 张示例实拍', '3 sample photos ready') }}</span>
      </div>
      <p v-if="error" class="form-error" role="alert">{{ t(errors[error][0], errors[error][1]) }}</p>
      <div class="journal-actions">
        <button type="button" class="make-poster" :disabled="busy" @click="generatePoster">{{ busy ? t('正在生成…', 'Creating…') : t('生成海报', 'Create poster') }} <TravelIcon name="arrow" :size="16" /></button>
        <a v-if="preview" :href="preview" download="CEMS-Travel-Swiss-Poster.png">{{ t('下载 PNG', 'Download PNG') }}</a>
      </div>
      <p class="form-note">{{ t('首页预览使用示例日程，所选照片只在当前浏览器中处理。', 'This preview uses the sample itinerary and processes selected photos in this browser.') }}</p>
    </div>

    <figure class="journal-preview">
      <img v-if="preview" :src="preview" :alt="t('含行程和感想的旅行海报预览', 'Preview of the travel poster with itinerary and reflection')" width="1080" height="1350" />
      <div v-else class="journal-placeholder" role="status">{{ busy ? t('正在生成海报…', 'Creating your poster…') : t('在这里预览海报', 'Your poster preview') }}</div>
      <figcaption v-if="preview" role="status">{{ previewIsCustom ? t('用你选的照片生成', 'Made with your photos') : t('瑞士实拍示例', 'Sample with real Swiss trip photos') }}</figcaption>
    </figure>
  </div>
</template>

<style scoped>
.journal-demo { display: grid; grid-template-columns: minmax(0,1.22fr) minmax(0,1fr); gap: clamp(15px,3vw,38px); align-items: center; }
.journal-form h3 { margin: 0; font: 650 clamp(1.35rem,2.65vw,2.1rem)/1.23 var(--welcome-display); letter-spacing: -.02em; }
.journal-form > p { margin: 8px 0 12px; color: var(--tt-text-secondary); font-size: .88rem; line-height: 1.6; }
.journal-context { padding: 11px; border-radius: 6px; border: 1px solid var(--tt-border); background: var(--tt-bg); }
.journal-context p { margin: 0 0 6px; display: flex; align-items: center; gap: 7px; color: var(--tt-text-secondary); font-size: .78rem; }
.journal-context p strong { color: var(--tt-ink); }
.reflection-label { display: block; margin-top: 9px; color: var(--tt-ink); font-size: .76rem; font-weight: 750; }
.journal-context textarea { display: block; width: 100%; min-height: 51px; margin-top: 4px; resize: vertical; padding: 7px; border: 1px solid var(--tt-border); border-radius: 4px; background: var(--tt-surface); color: var(--tt-ink); font-size: .79rem; line-height: 1.5; }
.journal-context textarea::placeholder { color: var(--tt-text-secondary); opacity: .9; }
.photo-input-row,.journal-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 11px; }
.photo-input-row { margin-top: 10px; }
.photo-input-row > span { color: var(--tt-text-secondary); font-size: .77rem; }
.photo-picker,.make-poster { display: inline-flex; align-items: center; gap: 7px; min-height: 41px; padding: 7px 11px; border: 1px solid var(--tt-border); border-radius: 5px; font-size: .83rem; font-weight: 750; cursor: pointer; }
.photo-picker { position: relative; overflow: hidden; background: var(--tt-surface); color: var(--tt-ink); }
.photo-picker:hover { background: var(--tt-surface-soft); }
.photo-picker:focus-within { outline: 2px solid var(--tt-accent); outline-offset: 2px; }
.photo-picker input { position: absolute; width: 1px; height: 1px; opacity: 0; }
.journal-actions { margin-top: 9px; }
.make-poster { background: var(--tt-primary); color: var(--tt-on-primary); border-color: transparent; }
.make-poster:hover { background: var(--tt-primary-hover); }
.make-poster:disabled { opacity: .65; cursor: wait; }
.journal-actions a { color: var(--tt-ink); font-size: .8rem; font-weight: 700; text-decoration: underline; }
.journal-form > .form-note,.journal-form > .form-error { margin: 6px 0 0; font-size: .74rem; }
.journal-form > .form-error { color: var(--tt-danger); }
.journal-preview { width: min(100%,352px); margin: 0 auto; }
.journal-preview img,.journal-placeholder { display: block; width: 100%; height: auto; aspect-ratio: 4 / 5; border: 1px solid var(--tt-border); background: #f7f2e7; box-shadow: var(--tt-shadow-md); }
.journal-placeholder { display: grid; place-items: center; color: #73562c; font-size: .85rem; }
.journal-preview figcaption { margin: 5px 0 0; text-align: center; color: var(--tt-text-secondary); font-size: .73rem; }
@media (max-width: 810px) { .journal-demo { grid-template-columns: minmax(0,1fr); } }
</style>

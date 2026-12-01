<script setup lang="ts">
import { t, locale, formatDate } from '@/i18n'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { locateOnce, type GeoFix } from '@/utils/geoLocation'
import { directionsUrl, readNavigationTarget, travelModes, validCoordinates, type NavigationTarget, type TravelMode } from '@/utils/navigation'
import TravelPlacesMap from '@/travel/TravelPlacesMap.vue'
import TravelIcon from '@/components/common/TravelIcon.vue'
import '@/travel/travel.css'

const route = useRoute()
const target = ref<NavigationTarget | null>(null), targetError = ref('')
const originKind = ref<'location' | 'manual'>('location'), manualOrigin = ref(''), fix = ref<GeoFix | null>(null)
const mode = ref<TravelMode>('transit'), locating = ref(false), error = ref('')
let attempt = 0
function discardLocation() { attempt++; locating.value = false; fix.value = null; error.value = '' }
function changeOrigin(kind: 'location' | 'manual') { if (kind !== originKind.value) { discardLocation(); originKind.value = kind } }
watch(() => route.fullPath, () => {
  discardLocation(); manualOrigin.value = ''; originKind.value = 'location'; target.value = null; targetError.value = ''
  try { target.value = readNavigationTarget(route.query) } catch (e) { targetError.value = e instanceof Error ? e.message : t('目的地信息不完整。') }
}, { immediate: true })
async function locate() {
  if (locating.value) return
  const current = ++attempt
  locating.value = true; fix.value = null; error.value = ''
  try {
    const result = await locateOnce({ useFresh: true, persist: false })
    if (current === attempt) fix.value = result
  } catch (e) {
    if (current === attempt) error.value = e instanceof Error ? e.message : t('暂时无法取得位置，请手动填写出发地。')
  } finally { if (current === attempt) locating.value = false }
}
const href = computed(() => {
  if (!target.value) return ''
  const origin = originKind.value === 'manual' ? manualOrigin.value.trim() : fix.value ? { lat: fix.value.lat, lon: fix.value.lon } : ''
  if (!origin) return ''
  try { return directionsUrl(target.value, origin, mode.value) } catch { return '' }
})
const hasTargetCoordinates = computed(() => !!target.value && validCoordinates(target.value.latitude, target.value.longitude))
const originInEurope = computed(() => !!fix.value && fix.value.lat >= 34 && fix.value.lat <= 72 && fix.value.lon >= -25 && fix.value.lon <= 45)
const points = computed(() => [
  ...(target.value && hasTargetCoordinates.value ? [{ id: 'destination', ...target.value, latitude: target.value.latitude ?? null, longitude: target.value.longitude ?? null, selected: true }] : []),
  ...(fix.value && originInEurope.value ? [{ id: 'origin', name: t('我的当前位置'), latitude: fix.value.lat, longitude: fix.value.lon, selected: false }] : []),
])
const accuracyText = computed(() => fix.value?.accuracy ? (locale.value==='zh-CN'?`精度约 ${Math.ceil(fix.value.accuracy)} 米`:`Accuracy about ${Math.ceil(fix.value.accuracy)} m`) : t('设备未提供定位精度'))
onBeforeUnmount(discardLocation)
</script>

<template>
  <div class="travel-page navigation-page">
    <RouterLink class="source" to="/home">{{ t("我的旅行") }}</RouterLink>
    <header class="navigation-heading"><div><span class="eyebrow">THE WAY THERE</span><h1>{{ t("下一站，从这里出发。") }}</h1><p class="muted">{{ t("先确定你在哪里，再选择适合这一程的走法。") }}</p></div><TravelIcon name="compass" :size="54" /></header>
    <div v-if="targetError" class="panel"><p class="error" role="alert">{{ targetError }}</p><RouterLink class="btn primary" to="/world-map">{{ t("返回欧洲地图") }}</RouterLink></div>
    <div v-else-if="target" class="navigation-layout">
      <section class="panel navigation-controls" :aria-label="t('出发地与出行方式')">
        <div class="route-stop"><span class="stop-dot origin-dot" /><div><span class="eyebrow">{{ t("出发地") }}</span><h2>{{ originKind === 'location' ? t('我的当前位置') : t('自己填写出发地') }}</h2></div></div>
        <div class="origin-options" :aria-label="t('选择出发地方式')"><button type="button" :aria-pressed="originKind==='location'" @click="changeOrigin('location')">{{ t("使用定位") }}</button><button type="button" :aria-pressed="originKind==='manual'" @click="changeOrigin('manual')">{{ t("手动填写") }}</button></div>
        <div v-if="originKind==='location'" class="location-controls">
          <p v-if="!fix" class="muted">{{ t("点击后，浏览器会请求本网站的位置权限。") }}</p>
          <div v-else class="location-result" role="status"><strong>{{ t("已取得当前位置") }}</strong><span>{{ fix.lat.toFixed(5) }}, {{ fix.lon.toFixed(5) }}</span><span>{{ accuracyText }} · {{ new Date(fix.timestamp).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'}) }}</span><p v-if="fix.accuracy>1000" class="notice">{{ t("定位范围较大，建议核对位置，或改用具体地址作为出发地。") }}</p></div>
          <button class="btn primary" type="button" :disabled="locating" @click="locate"><TravelIcon name="pin" :size="16" />{{ locating?t('正在获取位置…'):fix?t('重新定位'):t('获取我的当前位置') }}</button>
          <button v-if="fix" class="clear-location" type="button" @click="discardLocation">{{ t("清除本次位置") }}</button>
          <p v-if="locating" class="muted" role="status">{{ t("正在等待位置权限与设备定位，你也可以切换到手动填写。") }}</p>
          <p v-if="error" class="error" role="alert">{{ t(error) }} {{ t("可切换到“手动填写”继续。") }}</p>
        </div>
        <label v-else class="field manual-origin">{{ t("出发地地址、车站或酒店") }}<input v-model="manualOrigin" type="text" maxlength="400" :placeholder="t('例如：Zürich HB, Switzerland')" autocomplete="off" /><span class="muted">{{ t("尽量包含城市与国家，避免同名地点。") }}</span></label>
        <div class="route-stop destination-stop"><span class="stop-dot" /><div><span class="eyebrow">{{ t("目的地") }}</span><h2>{{ target.name }}</h2><p class="muted">{{ hasTargetCoordinates ? `${target.latitude}, ${target.longitude}` : t('将按地点名称查找，请在地图中确认具体入口。') }}</p></div></div>
        <fieldset class="travel-mode"><legend>{{ t("这一程，怎么走？") }}</legend><div><label v-for="choice in travelModes" :key="choice.value"><input v-model="mode" type="radio" name="travel-mode" :value="choice.value" />{{ choice.label }}</label></div></fieldset>
        <p class="muted route-privacy">{{ t("位置仅在本页临时使用，不写入账号或旅行分享。点击下方路线按钮后，出发地和目的地会交给 Google Maps 规划。") }}</p>
        <a v-if="href" class="btn primary navigation-submit" :href="href" target="_blank" rel="noopener noreferrer">{{ t("在 Google Maps 查看") }}{{ travelModes.find(m=>m.value===mode)?.label }}{{ t("路线") }}<TravelIcon name="arrow" :size="17" /></a>
        <button v-else class="btn navigation-submit" type="button" disabled>{{ t("先获取位置或填写出发地") }}</button>
        <p class="muted route-note">{{ t("换乘、班次、道路与预计用时以 Google Maps 的路线结果为准。") }}</p>
      </section>
      <aside class="navigation-map"><TravelPlacesMap v-if="hasTargetCoordinates" :points="points" /><div v-else class="panel"><TravelIcon name="map" :size="32" /><p>{{ t("这个地点还没有坐标。路线页会按名称查找目的地。") }}</p></div><p class="muted">{{ originInEurope?t('金色为目的地，深蓝为出发地；这里只标位置，实际路线请查看导航结果。'):t('先看看目的地周边。获取欧洲范围内的位置后，起点也会标在这里。') }}</p><p v-if="fix&&!originInEurope" class="muted">{{ t("当前位置在欧洲地图范围外，仍可提交出发地查看可用路线。") }}</p><RouterLink class="source" to="/world-map">{{ t("回到欧洲旅行地图") }}<TravelIcon name="arrow" :size="14" /></RouterLink></aside>
    </div>
  </div>
</template>

<style scoped>
.navigation-heading{display:flex;align-items:center;justify-content:space-between;gap:24px;padding:22px 0 30px}.navigation-heading>svg{color:var(--tt-accent);flex-shrink:0}.navigation-layout{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(280px,1fr);gap:32px;align-items:start}.navigation-controls{margin:0!important}.route-stop{display:flex;gap:15px;align-items:flex-start}.route-stop h2{font-size:20px;margin:8px 0 5px;overflow-wrap:anywhere}.stop-dot{width:12px;height:12px;border:3px solid var(--tt-accent);border-radius:50%;margin-top:3px;flex-shrink:0}.origin-dot{border-color:var(--tt-primary)}.origin-options{display:flex;gap:20px;margin:20px 0}.origin-options button{border:0;border-bottom:2px solid transparent;background:none;color:var(--tt-text-secondary);padding:10px 0;cursor:pointer;font:600 13px var(--tt-font-sans)}.origin-options button[aria-pressed=true]{border-color:var(--tt-accent);color:var(--tt-primary)}.location-controls .btn{margin-top:8px}.location-result{display:flex;flex-direction:column;gap:6px;color:var(--tt-text-secondary);font-size:12px;line-height:1.7}.location-result strong{color:var(--tt-primary)}.clear-location{border:0;background:none;text-decoration:underline;color:var(--tt-text-secondary);padding:12px;font:inherit;font-size:12px;cursor:pointer}.destination-stop{border-top:1px solid var(--tt-border);padding-top:24px;margin-top:26px}.destination-stop p{margin-bottom:0}.travel-mode{border:0;padding:0;margin:26px 0 0;min-width:0}.travel-mode legend{font-size:13px;font-weight:600;margin-bottom:12px}.travel-mode>div{display:flex;flex-wrap:wrap;gap:18px}.travel-mode label{display:flex;align-items:center;gap:7px;font-size:13px;cursor:pointer}.travel-mode input{width:16px;height:16px;accent-color:var(--tt-primary)}.route-privacy{font-size:11px;line-height:1.9;margin:24px 0 16px}.navigation-submit{width:100%;justify-content:space-between;white-space:normal}.route-note{font-size:11px;line-height:1.8;margin-bottom:0}.navigation-map>p{font-size:11px;line-height:1.9}.navigation-map>.source{display:inline-flex;gap:6px;align-items:center;margin-top:14px}.manual-origin{margin:15px 0}.origin-options button:focus-visible,.clear-location:focus-visible{outline:2px solid var(--tt-accent);outline-offset:3px}@media(max-width:800px){.navigation-layout{grid-template-columns:1fr}.navigation-map{order:2}.navigation-heading h1{font-size:28px}.navigation-heading>svg{width:38px;height:38px}}
</style>

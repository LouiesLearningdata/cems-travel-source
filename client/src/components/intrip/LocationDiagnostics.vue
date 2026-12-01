<template>
  <details class="location-diagnostics">
    <summary>{{ tr('定位检查与解决方法') }}</summary>
    <p>{{ environment }}</p>
    <p>{{ permission }}</p>
    <p>{{ tr('如果在内置浏览器中持续失败，请用手机浏览器或 Chrome 打开正式网站，再点击定位。') }}</p>
    <p>{{ tr('Mac：系统设置 → 隐私与安全性 → 定位服务，检查当前浏览器的权限。') }}</p>
    <p v-if="detail" class="native-reason">{{ tr('浏览器返回：') }}{{ detail }}</p>
  </details>
</template>
<script setup lang="ts">
import { t as tr, locale } from '@/i18n'
import { translateTemplate as tf } from '@/i18n/legacy'
import { onMounted, ref } from 'vue'
withDefaults(defineProps<{ detail?: string }>(), { detail: '' })
const environment = window.isSecureContext ? '连接检查通过：当前页面允许使用定位。' : '当前连接不支持定位，请使用 HTTPS 正式网站。'
const permission = ref('网站权限状态暂不可读取；请检查地址栏中的位置权限。')
onMounted(async () => {
  try {
    const state = (await navigator.permissions.query({ name: 'geolocation' })).state
    permission.value = state === 'granted' ? '网站定位权限已允许；仍需系统定位服务正常返回位置。'
      : state === 'denied' ? '网站定位权限被阻止：请在浏览器的网站设置中允许位置访问。'
      : '网站定位权限尚待确认：点击定位后，请允许浏览器弹出的请求。'
  } catch { /* Some embedded browsers do not expose the Permissions API. */ }
})
</script>
<style scoped>
.location-diagnostics { font-size: 12px; color: var(--tt-text-secondary); }
summary { cursor: pointer; font-weight: 600; }
p { margin: 6px 0; line-height: 1.5; }
.native-reason { overflow-wrap: anywhere; }
</style>

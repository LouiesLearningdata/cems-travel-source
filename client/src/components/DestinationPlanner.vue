<script setup lang="ts">
import { t, locale, formatDate } from '@/i18n'
import { computed, ref } from 'vue'
import { ElMessageBox } from 'element-plus'
import { useRouter } from 'vue-router'
import { createGuestPlan, listGuestPlans, normalizeDestinations, removeGuestPlan } from '@/utils/guestPlan'
import TravelIcon from '@/components/common/TravelIcon.vue'
const router = useRouter()
const selected = ref<string[]>([])
const error = ref('')
const recent = ref(listGuestPlans())
const showAll = ref(false)
async function remove(id: string) {
  try { await ElMessageBox.confirm(t('删除后无法恢复这份浏览器草稿。'), t('删除旅行草稿'), { confirmButtonText: t('删除草稿'), cancelButtonText: t('保留') }); removeGuestPlan(id); recent.value = listGuestPlans() }
  catch (cause) { if (cause !== 'cancel' && cause !== 'close') error.value = t('删除失败，请重试。') }
}
const regions = ['阿尔卑斯山区', '北欧', '巴尔干半岛', '法国 · 普罗旺斯', '意大利 · 托斯卡纳']
const countries = ['巴塞罗那', '瑞士', '维也纳', '西班牙', '奥地利', '法国', '意大利', '德国', '葡萄牙', '荷兰', '比利时', '英国', '爱尔兰', '挪威', '瑞典', '芬兰', '丹麦', '冰岛', '波兰', '捷克', '匈牙利', '希腊', '克罗地亚', '斯洛文尼亚', '斯洛伐克', '爱沙尼亚', '拉脱维亚', '立陶宛', '卢森堡', '马耳他', '罗马尼亚', '保加利亚', '阿尔巴尼亚', '黑山', '塞尔维亚', '波黑', '北马其顿', '摩尔多瓦', '乌克兰', '列支敦士登', '安道尔', '圣马力诺', '摩纳哥', '梵蒂冈', '塞浦路斯', '土耳其']
const options = computed(() => [...countries, ...regions])
function add(destination: string) { selected.value = normalizeDestinations([...selected.value, destination]) }
defineExpose({ add })
function start() {
  error.value = ''
  try { const plan = createGuestPlan(selected.value); router.push('/plan/' + plan.id) }
  catch { error.value = selected.value.length ? t('浏览器无法保存草稿，请允许本站使用本地存储后重试。') : t('请先选择至少一个国家、城市或地区。') }
}
</script>
<template>
  <section class="destination-launcher" aria-labelledby="plan-launch-heading">
    <div class="launcher-heading"><div><h2 id="plan-launch-heading">{{ t("想去哪里？从这里开始。") }}</h2><p>{{ t("选一个欧洲城市、一段地区深游，或把几个目的地连起来。先留下灵感，再慢慢把计划排好。") }}</p></div><TravelIcon name="compass" :size="34" /></div>
    <div class="launch-row"><div class="destination-field"><label id="destination-label" for="plan-destinations">{{ t("这次想去的城市、国家或地区") }}</label><el-select id="plan-destinations" v-model="selected" aria-labelledby="destination-label" multiple filterable allow-create default-first-option :multiple-limit="12" :placeholder="t('选择目的地，或输入欧洲地点后按回车')" size="large"><el-option v-for="name in options" :key="name" :label="t(name)" :value="name" /></el-select></div><el-button type="primary" size="large" @click="start">{{ t("开始规划旅行") }} <TravelIcon name="arrow" :size="17" /></el-button></div>
    <div class="suggestions"><span>{{ t("从熟悉的地方出发") }}</span><button v-for="name in [t('巴塞罗那'), t('瑞士'), t('维也纳')]" :key="name" type="button" @click="add(name)"><TravelIcon name="plus" :size="13" />{{ t(name) }}</button></div>
    <p class="hint"><TravelIcon name="lock" :size="13" />{{ t("无需登录 · 草稿保存在当前浏览器 · 群组旅行需登录") }}</p>
    <p v-if="error" class="error" role="alert">{{ t(error) }}</p>
    <div v-if="recent.length" class="recent"><span>{{ t("继续上次的计划") }}</span><div v-for="p in (showAll ? recent : recent.slice(0, 3))" :key="p.id" class="draft-link"><RouterLink :to="'/plan/' + p.id">{{ p.destinations.join(' · ') }} <TravelIcon name="arrow" :size="14" /></RouterLink><button type="button" :disabled="!!p.jobId" :title="p.jobId ? t('请先打开草稿并停止生成，再删除') : t('删除草稿')" :aria-label="t('删除草稿：') + p.destinations.join('、')" @click="remove(p.id)"><TravelIcon name="close" :size="14" /></button></div><button v-if="recent.length > 3" type="button" @click="showAll = !showAll">{{ showAll ? t('收起') : t('查看全部 ') + recent.length + t(' 份') }}</button></div>
  </section>
</template>
<style scoped>
.destination-launcher{padding:30px 32px;background:var(--tt-surface);border:1px solid var(--tt-border);border-radius:10px}.launcher-heading{display:flex;justify-content:space-between;gap:25px;align-items:center}.launcher-heading>svg{color:var(--tt-accent);flex-shrink:0}.launcher-heading h2{font-size:26px;font-weight:700;letter-spacing:-.03em}.launcher-heading p{color:var(--tt-text-secondary);font-size:13px;line-height:1.9;margin:10px 0 0;max-width:65ch}.launch-row{display:flex;align-items:flex-end;gap:14px;margin:26px 0 18px}.destination-field{flex:1;min-width:0}.destination-field label{display:block;font-size:12px;font-weight:600;margin-bottom:10px}.destination-field .el-select{width:100%}.launch-row>.el-button{height:42px;padding:0 23px;gap:12px}.suggestions{display:flex;gap:10px;align-items:center;font-size:11px;color:var(--tt-text-secondary);flex-wrap:wrap}.suggestions button{display:flex;align-items:center;gap:5px;border:1px solid var(--tt-border);border-radius:5px;background:var(--tt-surface);color:var(--tt-ink);padding:8px 10px;font:11px var(--tt-font-sans);cursor:pointer;min-height:35px}.suggestions button:hover{background:var(--tt-accent-light);border-color:var(--tt-accent)}.hint{display:flex;align-items:flex-start;gap:7px;font-size:10px;line-height:1.9;color:var(--tt-text-secondary);margin:20px 0 0}.hint svg{margin-top:2px;flex-shrink:0}.error{font-size:12px;color:var(--tt-danger);line-height:1.8}.recent{display:flex;align-items:center;gap:16px;flex-wrap:wrap;border-top:1px solid var(--tt-border);margin-top:22px;padding-top:19px;font-size:12px}.recent>span{font-size:11px;color:var(--tt-text-secondary)}.draft-link{display:flex;gap:8px;align-items:center}.draft-link a{display:flex;align-items:center;gap:7px}.draft-link button,.recent>button{display:flex;align-items:center;justify-content:center;border:0;background:none;color:var(--tt-text-secondary);cursor:pointer;font:11px var(--tt-font-sans);padding:6px}.draft-link button:disabled{opacity:.5;cursor:default}
@media(max-width:760px){.destination-launcher{padding:24px 20px}.launcher-heading h2{font-size:22px}.launcher-heading p{font-size:12px}.launcher-heading>svg{display:none}.launch-row{display:block;margin-top:22px}.launch-row>.el-button{margin:14px 0 0;width:100%;justify-content:space-between}.suggestions{gap:7px}.suggestions>span{flex-basis:100%;margin-bottom:4px}.suggestions button{font-size:11px;min-height:38px}.hint{font-size:9px}.recent{align-items:flex-start;gap:13px}.recent>span{flex-basis:100%}}
</style>

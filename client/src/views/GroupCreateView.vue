<script setup lang="ts">
import { t, locale, formatDate, registerMessages } from '@/i18n'
const brandAssets = import.meta.env.BASE_URL + 'brand/'
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { useGroupStore } from '@/stores/group'

const name = ref('')
const saving = ref(false)
const router = useRouter()
const group = useGroupStore()

async function create() {
  if (!name.value.trim()) {
    ElMessage.warning(t('请输入群组名称', 'Enter a group name'))
    return
  }
  saving.value = true
  try {
    const g = await group.create(name.value.trim())
    ElMessage.success(t('创建成功', 'Group created'))
    router.push('/group/' + g.id)
  } catch (e: any) {
    ElMessage.error(e?.message ? t(e.message) : t('创建失败', 'Could not create the group'))
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="group-entry">
    <div class="page-head">
      <h2>{{ t('创建旅行小队', 'Create a travel group') }}</h2>
      <p>{{ t('创建后你会获得一个邀请码，发给同伴加入即可匹配空闲时间。', 'Share the invitation code with your companions to compare availability.') }}</p>
    </div>
    <div class="group-entry-layout"><div class="group-entry-form">
      <el-input v-model="name" :placeholder="t('如：巴塞罗那周末小队', 'e.g. Barcelona weekend group')" :aria-label="t('旅行小队名称', 'Travel group name')" size="large" @keyup.enter="create" />
      <el-button type="primary" :loading="saving" size="large" style="margin-top: 16px" @click="create"> {{ t('创建群组', 'Create group') }} </el-button>
    </div>
    <aside class="group-entry-photo"><img :src="brandAssets + 'barcelona.jpg'" :alt="t('巴塞罗那奎尔公园的傍晚', 'Evening at Park Güell, Barcelona')" width="700" height="500" /><div><h3>{{ t('下一段旅程，', 'Your next journey,') }}<br />{{ t('和同学一起出发。', 'with your classmates.') }}</h3><span>{{ t('巴塞罗那 · 目的地风景参考', 'Barcelona · destination reference photo') }}</span></div></aside></div>
  </div>
</template>

<style scoped>
.group-entry{max-width:1040px;margin:4px auto}.page-head h2{font-size:31px;font-weight:750;letter-spacing:-.03em}.page-head p{font-size:12px;line-height:1.9;margin-top:12px;max-width:65ch}.group-entry-layout{display:grid;grid-template-columns:1fr 1fr;gap:50px;align-items:start;margin-top:32px}.group-entry-form{padding:32px;background:var(--tt-surface);border:1px solid var(--tt-border);border-radius:10px}.group-entry-form .el-button{font-size:12px}.group-entry-photo{position:relative;min-height:340px;border-radius:3px;overflow:hidden}.group-entry-photo img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.group-entry-photo>div{position:absolute;left:20px;bottom:20px;background:rgb(16 31 58 / .8);padding:18px 22px;color:#FFF;border-radius:5px}.group-entry-photo h3{color:#FFF;font-size:23px;font-weight:650;line-height:1.6}.group-entry-photo span{display:block;font-size:9px;color:#D9E1EE;margin-top:13px}
@media(max-width:760px){.group-entry-layout{display:block;margin-top:25px}.group-entry-photo{margin-top:25px;min-height:270px}.group-entry-form{padding:24px}.page-head h2{font-size:27px}.page-head p{font-size:12px}}
</style>

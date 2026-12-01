<script setup lang="ts">
import { t, locale, formatDate, registerMessages } from '@/i18n'
const brandAssets = import.meta.env.BASE_URL + 'brand/'
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { useGroupStore } from '@/stores/group'

const code = ref('')
const saving = ref(false)
const router = useRouter()
const group = useGroupStore()

async function join() {
  if (!code.value.trim()) {
    ElMessage.warning(t('请输入邀请码', 'Enter an invitation code'))
    return
  }
  saving.value = true
  try {
    const g = await group.join(code.value.trim())
    ElMessage.success(g.already_member ? t('你已在该群组中', 'You are already in this group') : t('加入成功', 'Joined successfully'))
    router.push('/group/' + g.id)
  } catch (e: any) {
    ElMessage.error(e?.message ? t(e.message) : t('加入失败', 'Could not join'))
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="group-entry">
    <div class="page-head">
      <h2>{{ t('加入旅行小队', 'Join a travel group') }}</h2>
      <p>{{ t('输入同伴分享的 6 位邀请码加入群组。', 'Enter the six-character invitation code shared by a companion.') }}</p>
    </div>
    <div class="group-entry-layout"><div class="group-entry-form">
      <el-input
        v-model="code"
        :placeholder="t('如：AB12CD', 'e.g. AB12CD')" :aria-label="t('旅行小队邀请码', 'Travel group invitation code')"
        size="large"
        style="text-transform: uppercase"
        maxlength="6"
        @keyup.enter="join"
      />
      <el-button type="primary" :loading="saving" size="large" style="margin-top: 16px" @click="join"> {{ t('加入群组', 'Join group') }} </el-button>
    </div>
    <aside class="group-entry-photo"><img :src="brandAssets + 'barcelona.jpg'" :alt="t('巴塞罗那奎尔公园的傍晚', 'Evening at Park Güell, Barcelona')" width="700" height="500" /><div><h3>{{ t('下一段旅程，', 'Your next journey,') }}<br />{{ t('和同学一起出发。', 'with your classmates.') }}</h3><span>{{ t('巴塞罗那 · 目的地风景参考', 'Barcelona · destination reference photo') }}</span></div></aside></div>
  </div>
</template>

<style scoped>
.group-entry{max-width:1040px;margin:4px auto}.page-head h2{font-size:31px;font-weight:750;letter-spacing:-.03em}.page-head p{font-size:12px;line-height:1.9;margin-top:12px;max-width:65ch}.group-entry-layout{display:grid;grid-template-columns:1fr 1fr;gap:50px;align-items:start;margin-top:32px}.group-entry-form{padding:32px;background:var(--tt-surface);border:1px solid var(--tt-border);border-radius:10px}.group-entry-form .el-button{font-size:12px}.group-entry-photo{position:relative;min-height:340px;border-radius:3px;overflow:hidden}.group-entry-photo img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.group-entry-photo>div{position:absolute;left:20px;bottom:20px;background:rgb(16 31 58 / .8);padding:18px 22px;color:#FFF;border-radius:5px}.group-entry-photo h3{color:#FFF;font-size:23px;font-weight:650;line-height:1.6}.group-entry-photo span{display:block;font-size:9px;color:#D9E1EE;margin-top:13px}
@media(max-width:760px){.group-entry-layout{display:block;margin-top:25px}.group-entry-photo{margin-top:25px;min-height:270px}.group-entry-form{padding:24px}.page-head h2{font-size:27px}.page-head p{font-size:12px}}
</style>

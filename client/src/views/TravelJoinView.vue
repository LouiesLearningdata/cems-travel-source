<script setup lang="ts">
import { t, locale, formatDate } from '@/i18n'
import { onMounted,ref } from 'vue'
import { useRoute,useRouter } from 'vue-router'
import { rpc } from '@/travel/service'
import '@/travel/travel.css'
const route=useRoute(),router=useRouter(),error=ref('')
onMounted(async()=>{try{const id=await rpc<string>('cems_join_trip',{p_code:route.params.code});await router.replace('/travel/'+id+'?tab=members')}catch(e){error.value=e instanceof Error?e.message:t('邀请不可用')}})
</script>
<template><section class="travel-page panel empty"><h1>{{ error?t('暂时无法加入旅行'):t('正在加入同行人的旅行…') }}</h1><p class="muted">{{ error || t('加入后默认拥有查看权限；发起人可以授予编辑权限。') }}</p><RouterLink class="btn" to="/home">{{ t("回到我的旅行") }}</RouterLink></section></template>

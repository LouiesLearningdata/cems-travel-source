<script setup lang="ts">
import { ref, watch } from 'vue'
import TravelIcon from '@/components/common/TravelIcon.vue'
import { t } from '@/i18n'
import { photoUrl } from '@/utils/places'
import type { IdeaPhoto } from '../../../server/shared/exchangeIdeas'

const props = withDefaults(defineProps<{
  photo: IdeaPhoto
  width?: number
  eager?: boolean
}>(), { width: 400 })
const broken = ref(false)
watch(() => props.photo.name, () => { broken.value = false })
</script>

<template>
  <figure class="idea-photo">
    <img v-if="!broken" :src="photoUrl(photo.name, width)" :alt="photo.subject"
      :loading="eager ? 'eager' : 'lazy'" decoding="async" @error="broken = true" />
    <a v-else class="idea-photo-missing" :href="photo.url" target="_blank" rel="noopener noreferrer">
      <TravelIcon name="image" :size="22" />{{ t('在地图上看照片', 'See the photo on Maps') }}
    </a>
    <figcaption v-if="photo.authors.length">
      <template v-for="author in photo.authors" :key="author.name + author.url">
        <a v-if="author.url" :href="author.url" target="_blank" rel="noopener noreferrer">{{ author.name }}</a>
        <span v-else>{{ author.name }}</span>
      </template>
    </figcaption>
  </figure>
</template>

<style scoped>
.idea-photo{position:relative;margin:0;height:100%;overflow:hidden;background:#e5ebe7}
.idea-photo img{display:block;object-fit:cover;width:100%;height:100%}
.idea-photo figcaption{position:absolute;right:7px;bottom:7px;max-width:calc(100% - 14px);padding:3px 6px;border-radius:4px;background:#101c31ba;color:white;font-size:10px;line-height:1.25;display:flex;flex-wrap:wrap;gap:4px 8px}
.idea-photo a{color:inherit}
.idea-photo-missing{height:100%;width:100%;padding:12px;color:var(--tt-primary)!important;display:flex;align-items:center;justify-content:center;gap:8px;font-size:12px}
</style>

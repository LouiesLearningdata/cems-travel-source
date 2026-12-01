<script setup lang="ts">
import { computed } from 'vue'
import { t } from '@/i18n'
import { campusKnowledgeFor, campusSchoolFor, type CampusEntry } from '../../../server/shared/campusKnowledge'

const props = defineProps<{ schoolName: string }>()
const school = computed(() => campusSchoolFor(props.schoolName))
const entries = computed(() => campusKnowledgeFor(props.schoolName))
const topic = (value: CampusEntry['topic']) => ({
  scheduling: t('排课', 'Scheduling'), attendance: t('出勤', 'Attendance'), exams: t('考试', 'Exams'),
  admin: t('手续', 'Admin'), housing: t('住宿', 'Housing'), life: t('生活', 'Life'),
})[value]
</script>

<template>
  <section v-if="school && entries.length" class="campus-kb" :aria-label="t('交换院校知识', 'Exchange school knowledge')">
    <header>
      <span class="semester-kicker">EXCHANGE KNOW-HOW</span>
      <h3>{{ t(school.name.zh, school.name.en) }} · {{ t('影响旅行安排的院校知识', 'School facts that shape your travel') }}</h3>
    </header>
    <article v-for="entry in entries" :key="entry.id">
      <div class="campus-kb-meta">
        <span class="campus-kb-topic">{{ topic(entry.topic) }}</span>
        <span v-if="entry.course">{{ entry.course.code }} {{ entry.course.name }}</span>
        <span class="campus-kb-source" :class="entry.source.kind">
          {{ entry.source.kind === 'official' ? t('学校官方', 'Official') : t('同学反馈 · ' + entry.source.reports + ' 条', 'Student report · ' + entry.source.reports) }}
        </span>
        <span>{{ entry.term }}</span>
      </div>
      <p>{{ t(entry.claim.zh, entry.claim.en) }}</p>
      <p class="campus-kb-impact">→ {{ t(entry.travelImpact.zh, entry.travelImpact.en) }}</p>
      <a v-if="entry.source.kind === 'official'" :href="entry.source.url" target="_blank" rel="noopener noreferrer">{{ entry.source.title }} ↗</a>
      <small v-else>{{ entry.source.cohort }} · {{ t('不是学校规定，以课程说明为准', 'Not a school rule — the course fact sheet decides') }}</small>
    </article>
  </section>
</template>

<style scoped>
.campus-kb{margin:22px 0 4px;padding:16px 18px;border:1px solid var(--tt-border);border-radius:10px;background:var(--tt-surface);text-align:left}
.campus-kb h3{margin:6px 0 4px;font-size:16px;color:var(--tt-primary)}
.semester-kicker{font-size:10px;letter-spacing:2px;color:var(--tt-accent-ink,#96743e)}
.campus-kb article{padding:12px 0;border-top:1px solid var(--tt-border);font-size:13px;line-height:1.6}
.campus-kb article p{margin:4px 0 0}
.campus-kb-meta{display:flex;flex-wrap:wrap;gap:6px 10px;font-size:11px;color:var(--tt-text-secondary)}
.campus-kb-topic{font-weight:700;color:var(--tt-primary)}
.campus-kb-source{padding:0 7px;border-radius:999px;background:#f6ead2;color:#7a5414}
.campus-kb-source.official{background:#e2efe9;color:#2b5e4d}
.campus-kb-impact{color:var(--tt-primary)}
.campus-kb a{font-size:12px;color:var(--tt-accent-ink,#96743e)}
.campus-kb small{font-size:11px;color:var(--tt-text-secondary)}
</style>

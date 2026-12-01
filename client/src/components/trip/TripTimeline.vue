<template>
  <div class="trip-timeline">
    <section v-for="(day, di) in localDays" v-show="!selectedDate || day.date === selectedDate" :key="day.date" class="tl-day">
      <button class="tl-day-head" type="button" @click="$emit('select-day', day.date)"><span class="tl-day-num">D{{ di + 1 }}</span><span>{{ day.date }}<small v-if="day.theme">{{ day.theme }}</small></span><span class="tl-day-count">{{ day.items.length }} {{ tr('项') }}</span></button>
      <p v-if="day.transport?.summary" class="tl-day-summary">{{ day.transport.summary }}</p>
      <slot name="day-extra" :day="day" :index="di" />
      <draggable v-model="day.items" group="trip-places" item-key="id" handle=".pc-handle" ghost-class="tl-ghost" :animation="160" :disabled="disabled" class="tl-list" @end="onEnd">
        <template #item="{ element, index }">
          <article :ref="el => setItemRef(element.id, el)" class="tl-item" :class="{ selected: element.id === selectedId, 'is-draft': draft, 'has-tag': draft && element.draft_tag }">
            <span v-if="draft && element.draft_tag" class="tl-draft-tag" :class="{ 'is-new': element.draft_tag === tr('新增', 'New') }">{{ element.draft_tag }}</span>
            <PlaceCard :place="element" :draggable="!disabled" @select="$emit('select-place', element.id)" />
            <div v-if="!disabled" class="tl-item-tools"><button type="button" :disabled="index === 0" :aria-label="tf('上移 {0}', [element.name])" @click="move(day.date, index, index - 1)">{{ tr('↑ 上移') }}</button><button type="button" :disabled="index === day.items.length - 1" :aria-label="tf('下移 {0}', [element.name])" @click="move(day.date, index, index + 1)">{{ tr('↓ 下移') }}</button><label>{{ tr('移到') }} <select :value="day.date" :aria-label="tf('移动 {0} 到其他日期', [element.name])" @change="moveToDay(day.date, index, ($event.target as HTMLSelectElement).value)"><option v-for="(target, ti) in localDays" :key="target.date" :value="target.date">D{{ ti + 1 }} · {{ target.date.slice(5) }}</option></select></label><button type="button" class="tl-edit" :aria-label="tr('编辑 ' + element.name, 'Edit ' + element.name)" @click="$emit('edit', element.id)">{{ tr('✎ 编辑', 'Edit') }}</button><button type="button" class="tl-remove" :aria-label="tr('删除 ' + element.name, 'Remove ' + element.name)" @click="$emit('remove', element.id)">{{ tr('✕ 删除', 'Remove') }}</button></div>
          </article>
        </template>
        <template #footer><div v-if="!day.items.length" class="tl-empty-day">{{ tr('这一天还没有安排') }}{{ disabled ? '' : tr('，可以添加或从其他日期移入') }}</div></template>
      </draggable>
    </section>
  </div>
</template>
<script setup lang="ts">
import { t as tr, locale } from '@/i18n'
import { translateTemplate as tf } from '@/i18n/legacy'
import { ref, watch, nextTick } from 'vue'
import draggable from 'vuedraggable'
import PlaceCard from './PlaceCard.vue'
import type { DayTransport, TransportSegment } from '@/utils/agentApi'
export interface TimelineItem { id: number; name: string; category: string; description?: string; visit_duration?: string; tips?: string; image_url?: string | null; image_credit?: string | null; lat?: number | null; lon?: number | null; transport_to_next?: TransportSegment | null; mountain_trail_id?: string | null; /** Draft only: 新增 or 已调整 compared with the formal itinerary */ draft_tag?: string ; intro?: string | null; intro_loading?: boolean; intro_sources?: { title: string; url: string }[] }
export interface TimelineDay { date: string; theme?: string; items: TimelineItem[]; transport?: DayTransport | null }
const props = defineProps<{ days: TimelineDay[]; selectedDate?: string; selectedId?: number; disabled?: boolean; draft?: boolean }>()
const emit = defineEmits<{ (e: 'select-day', date: string): void; (e: 'select-place', id: number): void; (e: 'reorder', rows: { id: number; itinerary_date: string; sort_order: number }[]): void; (e: 'remove', id: number): void; (e: 'edit', id: number): void }>()
const localDays = ref<TimelineDay[]>([])
const itemRefs = new Map<number, HTMLElement>()
function setItemRef(id: number, el: unknown) { if (el instanceof HTMLElement) itemRefs.set(id, el); else itemRefs.delete(id) }
watch(() => props.days, days => { localDays.value = days.map(d => ({ ...d, items: d.items.map(i => ({ ...i })) })) }, { immediate: true, deep: true })
watch(() => props.selectedId, async id => { await nextTick(); if (id !== undefined) itemRefs.get(id)?.scrollIntoView({ block: 'nearest', behavior: 'auto' }) })
function commit() { emit('reorder', localDays.value.flatMap(d => d.items.map((i, index) => ({ id: i.id, itinerary_date: d.date, sort_order: index })))) }
async function onEnd() { await nextTick(); commit() }
function move(date: string, index: number, target: number) { if (props.disabled) return; const day = localDays.value.find(d => d.date === date); if (!day || target < 0 || target >= day.items.length) return; const [item] = day.items.splice(index, 1); day.items.splice(target, 0, item); commit() }
function moveToDay(date: string, index: number, target: string) { if (props.disabled || date === target) return; const from = localDays.value.find(d => d.date === date), to = localDays.value.find(d => d.date === target); if (!from || !to) return; const [item] = from.items.splice(index, 1); to.items.push(item); commit(); emit('select-day', target) }
</script>
<style scoped>
.trip-timeline{display:flex;flex-direction:column;gap:18px}.tl-day{min-width:0}.tl-day-head{display:flex;align-items:center;gap:10px;width:100%;border:0;background:var(--tt-surface-soft,#f7f5f3);color:var(--tt-text,#222);text-align:left;border-radius:10px;padding:12px;font:inherit;font-size:13px;cursor:pointer}.tl-day-head small{display:block;font-size:12px;color:var(--tt-text-secondary);line-height:1.6;margin-top:5px}.tl-day-num{background:var(--tt-primary-soft);color:var(--tt-primary);border-radius:8px;padding:8px;font-weight:700}.tl-day-count{margin-left:auto;white-space:nowrap;color:var(--tt-text-secondary);font-size:12px}.tl-list{display:flex;flex-direction:column;gap:12px;padding-top:12px;min-height:40px}.tl-item{border:1px solid var(--tt-border);border-radius:12px;background:var(--tt-surface);min-width:0;overflow:hidden}.tl-item.selected{border-color:var(--tt-primary);box-shadow:0 0 0 1px var(--tt-primary)}.tl-day-summary{font-size:12px;color:var(--tt-text-secondary);line-height:1.7;margin:10px 0}.tl-item-tools{display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:0 10px 10px}.tl-item-tools button,.tl-item-tools select{font:inherit;font-size:12px;border:1px solid var(--tt-border);border-radius:6px;padding:6px 8px;background:var(--tt-surface);color:var(--tt-text-secondary);cursor:pointer}.tl-item-tools button:disabled{opacity:.4;cursor:default}.tl-item-tools label{font-size:12px;color:var(--tt-text-secondary);margin-left:auto}.tl-item-tools .tl-remove{color:#b3261e;border-color:#f1c9c5}.tl-item-tools .tl-remove:hover{background:#fdf0ef}.tl-empty-day{padding:24px 16px;border:1px dashed var(--tt-border);border-radius:10px;text-align:center;font-size:13px;color:var(--tt-text-secondary);line-height:1.7}.tl-ghost{opacity:.4}.tl-item{position:relative}.tl-item.is-draft{border:1.5px dashed #a87a2c;background:#fffaf0}.tl-draft-tag{position:absolute;top:10px;right:10px;z-index:1;font-size:11px;font-weight:600;line-height:1;padding:4px 7px;border-radius:5px;border:1px dashed #a87a2c;color:#8a6420;background:#fdf3df}.tl-item.has-tag :deep(.pc-name-row){padding-right:62px}.tl-draft-tag.is-new{border-style:solid;background:#a87a2c;color:#fff}@media(pointer:coarse){.tl-item-tools button,.tl-item-tools select{min-height:44px}}
</style>

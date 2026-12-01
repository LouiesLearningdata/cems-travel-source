<script setup lang="ts">
import { t } from '@/i18n'
import { computed, nextTick, ref } from 'vue'
import { useAuthStore } from '@/stores/auth'
import type { GroupGearItem, TripData } from '../../../server/shared/travel'

/**
 * Who brings what for the whole group. Items linked to an account can only be ticked by that person;
 * unlinked items (e.g. "Everyone") can be ticked by any editor. Saving uses the workspace's normal save.
 */
const props = defineProps<{ modelValue: TripData; editable: boolean; persist: () => Promise<void> }>()
const emit = defineEmits<{ 'update:modelValue': [value: TripData] }>()
const auth = useAuthStore()
const items = computed(() => props.modelValue.groupGear || [])
const busy = ref(false), error = ref(''), adding = ref(false), form = ref({ item: '', owner: '', mine: true })
const canTick = (g: GroupGearItem) => props.editable && (!g.ownerUid || g.ownerUid === auth.uid)
const canRemove = (g: GroupGearItem) => props.editable && (!g.ownerUid || g.ownerUid === auth.uid)

async function save(next: GroupGearItem[]) {
  busy.value = true; error.value = ''
  const before = props.modelValue.groupGear
  emit('update:modelValue', { ...props.modelValue, groupGear: next })
  try { await nextTick(); await props.persist() }
  catch (e) { emit('update:modelValue', { ...props.modelValue, groupGear: before }); error.value = e instanceof Error ? e.message : t('暂未保存', 'Not saved yet') }
  finally { busy.value = false }
}
function toggle(g: GroupGearItem) { if (canTick(g) && !busy.value) void save(items.value.map(x => x.id === g.id ? { ...x, packed: !x.packed } : x)) }
function remove(g: GroupGearItem) { if (canRemove(g) && !busy.value) void save(items.value.filter(x => x.id !== g.id)) }
function add() {
  const item = form.value.item.trim(), owner = form.value.mine ? (auth.nickname || t('我', 'Me')) : form.value.owner.trim()
  if (!item || !owner) { error.value = t('请填写装备和负责人', 'Add the item and who brings it'); return }
  const next: GroupGearItem = { id: 'gear-' + Date.now().toString(36), item, owner, packed: false, ...(form.value.mine && auth.uid ? { ownerUid: auth.uid } : {}) }
  form.value = { item: '', owner: '', mine: true }; adding.value = false
  void save([...items.value, next])
}
const packedCount = computed(() => items.value.filter(g => g.packed).length)
</script>

<template>
  <section class="panel group-gear" aria-labelledby="group-gear-title">
    <div class="row between gear-head">
      <div>
        <p class="gear-kicker">{{ t('团队装备', 'GROUP GEAR') }} · {{ modelValue.startDate.slice(5) }} – {{ modelValue.endDate.slice(5) }}</p>
        <h2 id="group-gear-title">{{ t('谁带什么', 'Who brings what') }}</h2>
      </div>
      <span class="muted">{{ items.length ? t(`${packedCount}/${items.length} 已装好 · 每人只勾自己的`, `${packedCount}/${items.length} packed · each person ticks their own`) : t('还没有分工', 'Nothing assigned yet') }}</span>
    </div>
    <ul class="gear-list">
      <li v-for="g in items" :key="g.id">
        <label :class="{ locked: !canTick(g) }">
          <input type="checkbox" :checked="g.packed" :disabled="!canTick(g) || busy" @change="toggle(g)" />
          <span>{{ g.item }}</span>
        </label>
        <span class="gear-owner">{{ g.owner }} · {{ g.packed ? t('已装好', 'packed') : t('待装', 'to pack') }}</span>
        <button v-if="canRemove(g)" type="button" class="link" :aria-label="t('移除 ', 'Remove ') + g.item" :disabled="busy" @click="remove(g)">×</button>
      </li>
    </ul>
    <form v-if="adding" class="gear-form" @submit.prevent="add">
      <input v-model="form.item" maxlength="80" :placeholder="t('例如：无人机', 'Drone')" :aria-label="t('装备', 'Item')" />
      <label class="gear-mine"><input v-model="form.mine" type="checkbox" /> {{ t('我来带', 'I bring it') }}</label>
      <input v-if="!form.mine" v-model="form.owner" maxlength="60" :placeholder="t('负责人，例如：所有人', 'Everyone')" :aria-label="t('负责人', 'Owner')" />
      <button class="btn primary small" :disabled="busy">{{ t('添加', 'Add') }}</button>
      <button type="button" class="btn small" @click="adding = false">{{ t('取消', 'Cancel') }}</button>
    </form>
    <button v-else-if="editable" type="button" class="btn small" @click="adding = true">{{ t('添加装备', 'Add an item') }}</button>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
  </section>
</template>

<style scoped>
.group-gear{margin:16px 0 0}
.gear-head{align-items:flex-end;gap:12px;flex-wrap:wrap}
.gear-head h2{margin:0}
.gear-kicker{font-size:11px;letter-spacing:.12em;font-weight:700;color:var(--tt-accent-ink);margin:0 0 6px}
.gear-list{list-style:none;padding:0;margin:12px 0}
.gear-list li{display:flex;align-items:center;gap:12px;padding:10px 0;border-top:1px solid var(--tt-border)}
.gear-list label{display:flex;align-items:center;gap:10px;flex:1;min-width:0;cursor:pointer}
.gear-list label.locked{cursor:default}
.gear-list input[type=checkbox]{width:17px;height:17px;accent-color:#36715F}
.gear-owner{font-size:12.5px;color:var(--tt-text-secondary);white-space:nowrap}
.gear-list .link{border:0;background:none;color:var(--tt-text-secondary);font-size:16px;cursor:pointer;padding:0 4px}
.gear-form{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:8px}
.gear-form input:not([type]){min-height:38px;padding:6px 10px;border:1px solid var(--tt-border);border-radius:8px;background:var(--tt-surface);color:var(--tt-text)}
.gear-mine{display:flex;align-items:center;gap:6px;font-size:13px}
</style>

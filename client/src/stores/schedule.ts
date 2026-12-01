import { defineStore } from 'pinia'
import { db } from '@/utils/cloudbase'
import { readCache, writeCache } from '@/utils/cache'
import { useAuthStore } from './auth'

export interface ScheduleItem {
  id?: number
  user_id: string
  activity_name: string
  remark: string
  week_list: number[]
  weekday: number
  /** 忙碌开始时间：距 00:00 的分钟数，0 = 00:00 */
  start_min: number
  /** 忙碌结束时间：距 00:00 的分钟数，1440 = 24:00 */
  end_min: number
  schedule_date: string
  /** 'trip' = 由群组旅行提案自动生成，不可手动编辑/删除 */
  source_type?: 'manual' | 'trip'
  /** source_type='trip' 时为 travel_proposal.id */
  source_id?: number | null
}

/** 是否由旅行提案派生（这类日程归群组管，个人日历只展示） */
export function isTripSchedule(s: ScheduleItem): boolean {
  return s.source_type === 'trip'
}

function calendarDay(value: string) {
  return /^\d{4}-\d{2}-\d{2}(?:$|T)/.test(value) ? value.slice(0,10) : ''
}

export function calendarImportDate(events: readonly Pick<ScheduleItem,'schedule_date'>[], timeZone?:string) {
  const today = new Intl.DateTimeFormat('en-CA',{ ...(timeZone ? {timeZone} : {}), year:'numeric',month:'2-digit',day:'2-digit' }).format(new Date())
  const dates = events.map(event=>calendarDay(event.schedule_date)).filter(Boolean).sort()
  return dates.find(date=>date>=today) ?? dates.at(-1)
}

export const useScheduleStore = defineStore('schedule', {
  state: () => ({
    items: [] as ScheduleItem[],
    loading: false,
    /** 数据加载失败原因；为空表示正常 */
    loadError: '' as string,
    /** 当前选中的查看日期 */
    selectedDate: '' as string,
    ownerId: '',
    loadRevision: 0,
  }),
  getters: {
    /** 按日期分组的日程 Map<dateStr, ScheduleItem[]> */
    byDate(state): Record<string, ScheduleItem[]> {
      const map: Record<string, ScheduleItem[]> = {}
      for (const s of state.items) {
        const key = s.schedule_date || ''
        ;(map[key] ||= []).push(s)
      }
      return map
    },
    /** 有日程的日期集合（用于月历标记） */
    datesWithSchedules(state): Set<string> {
      return new Set(state.items.map((s) => s.schedule_date).filter(Boolean))
    },
  },
  actions: {
    async load() {
      const uid = useAuthStore().uid
      if (!uid) return
      const cacheKey = `schedule:${uid}`
      const cached = readCache<ScheduleItem[]>(cacheKey)
      if (this.ownerId!==uid) {
        this.ownerId=uid
        this.items=(cached??[]).map(item=>({...item,schedule_date:calendarDay(item.schedule_date)}))
        this.selectedDate=''
      }
      const revision=++this.loadRevision
      const current=()=>revision===this.loadRevision&&useAuthStore().uid===uid
      this.loading = true
      try {
        const result:ScheduleItem[]=[]
        const pageSize=400
        for(let offset=0;;offset+=pageSize){
          const {data,error}=await db.from('user_schedule').select('*').eq('user_id',uid)
            .order('schedule_date',{ascending:true}).order('id',{ascending:true}).range(offset,offset+pageSize-1)
          if(!current())return
          if(error)throw error
          const page=(data??[]) as ScheduleItem[]
          result.push(...page.map(item=>({...item,schedule_date:calendarDay(item.schedule_date)})))
          if(page.length<pageSize)break
        }
        this.items = result
        writeCache(cacheKey, this.items)
        this.loadError = ''
      } catch (e) {
        // 数据库不可达时保留上一次的数据，不让日历直接“空掉”
        if(!current())return
        console.error('[schedule] 加载日程失败', e)
        this.loadError = cached
          ? '日程加载失败，当前显示的是上次缓存的内容'
          : '日程数据加载失败，请检查网络后重试'
      } finally {
        if(current())this.loading = false
      }
    },
    async add(payload: Omit<ScheduleItem, 'id' | 'user_id'>) {
      const uid = useAuthStore().uid
      const { data, error } = await db
        .from('user_schedule')
        .insert({ ...payload, user_id: uid } as any)
        .select()
        .single()
      if (error) throw error
      const schedId = (data as any).id
      // 同步写入脱敏忙碌格（带上 schedule_date，匹配时按真实日期聚合）。
      // 一条日程 = 一个时间区间 = 一行；section 仅为兼容旧唯一索引的占位值。
      const { error: e2 } = await db.from('schedule_busy').insert({
        user_id: uid,
        weekday: payload.weekday,
        section: 0,
        start_min: payload.start_min,
        end_min: payload.end_min,
        schedule_id: schedId,
        schedule_date: payload.schedule_date,
      } as any)
      if (e2) throw e2
      await this.load()
    },
    async remove(id: number) {
      // 旅程派生的日程归群组管：删了也会被下次同步重建，且会让各群视图瞬间失配
      if (isTripSchedule(this.items.find((s) => s.id === id)!)) {
        throw new Error('这是群组旅程自动生成的日程，请在对应群里取消/退出该旅行')
      }
      const { error } = await db.from('user_schedule').delete().eq('id', id)
      if (error) throw error
      await db.from('schedule_busy').delete().eq('schedule_id', id)
      await this.load()
    },
    /** 修改已存在日程：更新主表并重建脱敏忙碌格 */
    async update(
      id: number,
      payload: Pick<ScheduleItem, 'activity_name' | 'remark' | 'start_min' | 'end_min' | 'weekday'>,
    ) {
      const uid = useAuthStore().uid
      const { error } = await db.from('user_schedule').update(payload).eq('id', id)
      if (error) throw error
      // 重建 schedule_busy：先删后插，同样只占一行
      await db.from('schedule_busy').delete().eq('schedule_id', id)
      const { error: e2 } = await db.from('schedule_busy').insert({
        user_id: uid,
        weekday: payload.weekday,
        section: 0,
        start_min: payload.start_min,
        end_min: payload.end_min,
        schedule_id: id,
        schedule_date: (this.items.find((s) => s.id === id)?.schedule_date) || '',
      } as any)
      if (e2) throw e2
      await this.load()
    },
    /** Save the events and the corresponding busy intervals in one transaction. */
    async importBatch(
      payloads: Omit<ScheduleItem, 'id' | 'user_id'>[],
      options: {deduplicate?:boolean;timeZone?:string} = {},
    ) {
      const uid = useAuthStore().uid
      if (!uid) throw new Error('未登录')
      if (!payloads.length) return 0
      const {data,error}=await db.rpc('cems_import_calendar',{
        p_owner_id:uid,p_deduplicate:options.deduplicate??true,p_timezone:options.timeZone??null,
        p_events:payloads.map(event=>({calendar_date:event.schedule_date,activity_name:event.activity_name,
          start_min:event.start_min,end_min:event.end_min,remark:event.remark})),
      })
      if(error)throw error
      if(typeof data!=='number'||!Number.isInteger(data)||data<0||data>payloads.length)throw new Error('课表保存结果不完整')
      if(useAuthStore().uid===uid)await this.load()
      return data
    },
  },
})

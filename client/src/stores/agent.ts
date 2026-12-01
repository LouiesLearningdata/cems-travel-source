import { defineStore } from 'pinia'
import { db } from '@/utils/cloudbase'
import { useAuthStore } from './auth'
import { useGroupStore, type TravelProposal } from './group'
import type { Outline } from '@/utils/agentApi'
import { alignSegments } from '@/utils/transport'

/** 成员汇合信息（trip_member_info 表） */
export interface TripMemberInfo {
  id?: number
  proposal_id: number
  user_id: string
  arrival_time: string
  arrival_method: 'flight' | 'train' | 'bus' | 'car' | 'other'
  arrival_place: string
  departure_time: string
  departure_method: 'flight' | 'train' | 'bus' | 'car' | 'other'
  departure_place: string
  interests: string[]
  notes: string
  create_time?: string
  update_time?: string
}

/** 规划输入（trip_plan_input 表）：团队目标 + 攻略解析结果 + 风格/推荐/勾选 POI */
export interface TripPlanInput {
  id?: number
  proposal_id: number
  goals: string
  guide: unknown | null
  /** 旅行风格（选择器结果） */
  style?: unknown | null
  /** 地区推荐结果 */
  recommendation?: unknown | null
  /** 用户勾选的 POI 名称列表 */
  selected_pois?: string[]
  /** 手动指定的出行人数；null/undefined 表示取群成员数 */
  member_count?: number | null
  /** 住宿安排（JSONB，一段入住 = 一条） */
  lodging?: unknown | null
  updated_by?: string
  create_time?: string
  update_time?: string
}

/** 旅行大纲（travel_outline 表行） */
export interface TravelOutlineRow {
  id: number
  proposal_id: number
  version: number
  outline: Outline
  /** draft = not yet applied; published = applied to the itinerary; discarded = the traveller dropped it */
  status: 'draft' | 'published' | 'discarded'
  created_by: string
  create_time: string
  update_time: string
}

export const useAgentStore = defineStore('agent', {
  state: () => ({
    /** 行程规划器（跨组件打开：提案按钮 / 成团自动 / 全局助手动作） */
    plannerProposalId: null as number | null,
    /** 全局助手面板 */
    assistantOpen: false,
    assistantRevision: { proposalId: 0, at: 0 },
  }),
  actions: {
    openPlanner(proposalId: number) {
      this.plannerProposalId = proposalId
    },
    closePlanner() {
      this.plannerProposalId = null
    },

    /* ---- 成员汇合信息（RLS：本人可写，群内可读） ---- */

    async loadMemberInfos(proposalId: number): Promise<TripMemberInfo[]> {
      const { data, error } = await db
        .from('trip_member_info')
        .select('*')
        .eq('proposal_id', proposalId)
      if (error) throw error
      const rows = (data as any[]) || []
      return rows.map((r) => ({ ...r, interests: Array.isArray(r.interests) ? r.interests : [] }))
    },

    async saveMyMemberInfo(payload: Omit<TripMemberInfo, 'id' | 'user_id' | 'create_time' | 'update_time'>) {
      const uid = useAuthStore().uid
      if (!uid) throw new Error('请先登录')
      const { error } = await db
        .from('trip_member_info')
        .upsert(
          { ...payload, user_id: uid } as any,
          { onConflict: 'proposal_id,user_id' } as any
        )
      if (error) throw error
    },

    /* ---- 规划输入（团队目标 + 攻略，每个提案一行） ---- */

    async loadPlanInput(proposalId: number): Promise<TripPlanInput | null> {
      const { data, error } = await db
        .from('trip_plan_input')
        .select('*')
        .eq('proposal_id', proposalId)
        .limit(1)
      if (error) throw error
      return ((data as any[]) || [])[0] ?? null
    },

    async savePlanInput(
      proposalId: number,
      goals: string,
      guide: unknown | null,
      extra?: {
        style?: unknown | null
        recommendation?: unknown | null
        selectedPois?: string[]
        /** 手动指定的出行人数；null 表示取群成员数 */
        memberCount?: number | null
        /** 住宿安排（一段入住 = 一条） */
        lodging?: unknown | null
      },
      expected?: TripPlanInput | null,
    ): Promise<TripPlanInput> {
      const uid = useAuthStore().uid
      if (!uid) throw new Error('请先登录')
      const row: Record<string, unknown> = {
        proposal_id: proposalId,
        goals,
        guide: guide ?? null,
        updated_by: uid,
        update_time: new Date().toISOString(),
      }
      if (extra) {
        if (extra.style !== undefined) row.style = extra.style ?? null
        if (extra.memberCount !== undefined) row.member_count = extra.memberCount
        if (extra.recommendation !== undefined) row.recommendation = extra.recommendation ?? null
        if (extra.selectedPois !== undefined) row.selected_pois = extra.selectedPois
        if (extra.lodging !== undefined) row.lodging = extra.lodging ?? null
      }
      // The planning page uses compare-and-save; legacy callers keep their existing upsert behavior.
      let query
      if (expected === undefined) query=db.from('trip_plan_input').upsert(row as never,{onConflict:'proposal_id'} as never)
      else if(expected === null) query=db.from('trip_plan_input').insert(row as never)
      else {
        let update=db.from('trip_plan_input').update(row as never).eq('proposal_id',proposalId).eq('id',expected.id)
        for(const key of ['goals','update_time','style','guide','recommendation','selected_pois','lodging','member_count'] as const) {
          const value=expected[key]
          if(value===null || value===undefined) update=update.is(key,null)
          else update=update.eq(key,typeof value==='object'?JSON.stringify(value):value)
        }
        query=update
      }
      const {data,error}=await query.select('*')
      if(error) throw new Error(expected!==undefined?'保存未完成，请核对网络、权限或其他成员的更新。当前填写内容仍保留。':error.message)
      if(!Array.isArray(data)||data.length!==1) throw new Error('规划已被其他成员更新，请先核对最新内容；当前填写内容仍保留')
      return data[0] as TripPlanInput
    },

    /* ---- 旅行大纲（版本化） ---- */

    async loadOutline(proposalId: number): Promise<TravelOutlineRow | null> {
      const { data, error } = await db
        .from('travel_outline')
        .select('*')
        .eq('proposal_id', proposalId)
        .order('version', { ascending: false })
        .limit(1)
      if (error) throw error
      return ((data as any[]) || [])[0] ?? null
    },

    /** 批量判断哪些提案已有保存的大纲（用于入口徽标） */
    async outlineExistsMap(proposalIds: number[]): Promise<Record<number, boolean>> {
      if (!proposalIds.length) return {}
      const { data, error } = await db
        .from('travel_outline')
        .select('proposal_id, version')
        .in('proposal_id', proposalIds)
      if (error) throw error
      const map: Record<number, boolean> = {}
      for (const row of (data as any[]) || []) {
        map[row.proposal_id] = true
      }
      return map
    },

    async saveOutline(proposalId: number, outline: Outline, prevVersion: number): Promise<TravelOutlineRow> {
      const uid = useAuthStore().uid
      if (!uid) throw new Error('请先登录')
      const { data, error } = await db
        .from('travel_outline')
        .insert({
          proposal_id: proposalId,
          version: prevVersion + 1,
          outline,
          status: 'draft',
          created_by: uid,
        } as any)
        .select()
        .single()
      if (error) throw error
      return data as TravelOutlineRow
    },

    /** Mark one outline version as applied or discarded. Proposal members may update outlines (RLS outline_update). */
    async setOutlineStatus(proposalId: number, version: number, status: TravelOutlineRow['status']) {
      const { error } = await db
        .from('travel_outline')
        .update({ status, update_time: new Date().toISOString() } as any)
        .eq('proposal_id', proposalId)
        .eq('version', version)
      if (error) throw error
    },

    /**
     * 应用大纲到正式行程：先完成转换，再由单次事务 RPC 替换 agent 条目，保留 manual 条目。
     */
    async applyOutlineToItinerary(proposalId: number, outline: Outline) {
      if (!useAuthStore().uid) throw new Error('请先登录')
      if (!Number.isSafeInteger(proposalId) || proposalId <= 0) throw new Error('旅行标识不正确')
      // 转换失败不会开始保存；交通与地点 detail 契约保持不变。
      const rows: {
        proposal_id: number; itinerary_date: string; category: 'attraction'; content: string
        sort_order: number; source: 'agent'; detail: Record<string, unknown>
      }[] = []
      outline.days.forEach((day, di) => {
        const dayTransport = day.transport
          ? {
              city: day.transport.city || '',
              summary: day.transport.summary || '',
              modes: Array.isArray(day.transport.modes) ? day.transport.modes : [],
            }
          : null
        const segments = alignSegments(
          day.places.map((p) => p.name),
          day.transport?.segments
        )
        day.places.forEach((place, pi) => {
          rows.push({
            proposal_id: proposalId,
            itinerary_date: day.date,
            category: 'attraction',
            content: place.name.slice(0, 200),
            sort_order: di * 100 + pi,
            source: 'agent',
            detail: {
              name: place.name,
              /** AI 给出的规范外文名：坐标缺失时作为地理编码首选检索词 */
              search_query: place.search_query || '',
              description: place.description,
              visit_duration: place.visit_duration,
              tips: place.tips,
              image_url: place.image_url,
              lat: place.lat ?? null,
              lon: place.lon ?? null,
              address: place.address || '',
              /** 关联的瑞士山区徒步路线 id（前端据此渲染山区路线子卡） */
              mountain_trail_id: place.mountain_trail_id ?? null,
              theme: day.theme,
              weather: day.weather,
              /** 当日当地交通出行方案（供时间轴/地图展示） */
              day_transport: dayTransport,
              /** 本站 → 下一站的当地交通方式 */
              transport_to_next: segments[pi] ?? null,
            },
          })
        })
      })
      // 空数组也提交，由数据库原子清理旧 agent 行。RPC 失败时不回退到先删后写。
      const { error } = await db.rpc('apply_outline_to_itinerary', { p_proposal_id: proposalId, p_rows: rows })
      if (error) throw error
      // 事务成功后刷新行程数据。
      const gid = useGroupStore().proposals.find((p) => p.id === proposalId)?.group_id
      if (gid) await useGroupStore().loadProposals(gid)
    },
  },
})

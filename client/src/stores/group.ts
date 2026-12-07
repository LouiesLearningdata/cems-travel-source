import { defineStore } from 'pinia'
import { db } from '@/utils/cloudbase'
import { clearCache, readCache, writeCache } from '@/utils/cache'
import { proposalInfoFromInput, type ProposalInfo, type ProposalInfoInput } from '@/travel/proposalInfo'
import { MINUTES_PER_DAY } from '@/constants'
import { locatePlace } from '@/utils/mapGeo'
import { useAuthStore } from './auth'

export interface GroupInfo {
  id?: number
  group_name: string
  invite_code: string
  owner_id: string
}

export interface MemberView {
  uid: string
  nickname: string
}

export interface TravelProposal {
  id: number
  /** 群组提案为群 id；个人提案为 null（见 docs/archive/SPEC-PersonalTrip.md） */
  group_id: number | null
  proposer_id: string
  destination: string
  start_date: string
  end_date: string
  estimated_cost: number
  note: string
  status: string
  create_time: string
  share_link: string
  /** 提案邀请码（不邀请时为 null） */
  invite_code?: string | null
}

export interface TravelResponse {
  id: number
  proposal_id: number
  user_id: string
  response: 'accepted' | 'rejected'
  create_time: string
}

export type ItineraryCategory = 'attraction' | 'food' | 'accommodation' | 'transport' | 'note'

/** 群组日历里一天的忙碌区间（分钟，0 = 00:00，1440 = 24:00） */
export interface BusyEntry {
  uid: string
  nickname: string
  start: number
  end: number
  /** 'trip' = 由旅行提案派生，'manual' = 手动添加的日程 */
  sourceType: 'manual' | 'trip'
  /** sourceType='trip' 时为 travel_proposal.id */
  sourceId: number | null
}

export interface TravelItineraryItem {
  id: number
  proposal_id: number
  itinerary_date: string
  category: ItineraryCategory
  content: string
  sort_order: number
  create_time: string
  /** 行程来源：manual（手工）| agent（AI 生成）；旧行无此字段视为 manual */
  source?: 'manual' | 'agent'
  /** AI 条目的结构化详情（图片/介绍/时长/提示等）；手工条目为空 */
  detail?: Record<string, unknown> | null
}

// 6 位邀请码：使用无歧义字符集（去掉 I O 0 1），与数据库 create_group 一致
function genInviteCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let code = ''
  for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)]
  return code
}

/** 将 Date 对象或 'YYYY-MM-DD' / 带时区的字符串规整为 YYYY-MM-DD */
function fmtDateOnly(v: any): string {
  if (!v) return ''
  if (typeof v === 'string') {
    // 取前 10 位（兼容 'YYYY-MM-DD' 与 'YYYY-MM-DDTHH:mm:ss.xxxZ'）
    return v.slice(0, 10)
  }
  if (v instanceof Date) {
    const y = v.getFullYear()
    const m = String(v.getMonth() + 1).padStart(2, '0')
    const d = String(v.getDate()).padStart(2, '0')
    return `${y}-${m}-${d}`
  }
  return ''
}

/** 同时保留个人旅行和小队提案；同一提案按 id 去重。 */
async function loadAccessibleProposals(uid: string, groupIds: number[]): Promise<TravelProposal[]> {
  const [owned, grouped] = await Promise.all([
    db.from('travel_proposal').select('*').eq('proposer_id', uid),
    groupIds.length
      ? db.from('travel_proposal').select('*').in('group_id', groupIds)
      : Promise.resolve({ data: [], error: null }),
  ])
  if (owned.error) throw owned.error
  if (grouped.error) throw grouped.error
  const byId = new Map<number, TravelProposal>()
  for (const p of [...((owned.data as TravelProposal[]) || []), ...((grouped.data as TravelProposal[]) || [])]) {
    byId.set(p.id, p)
  }
  return [...byId.values()].sort((a, b) => b.create_time.localeCompare(a.create_time))
}

export const useGroupStore = defineStore('group', {
  state: () => ({
    myGroups: [] as GroupInfo[],
    members: [] as MemberView[],
    proposals: [] as TravelProposal[],
    responses: [] as TravelResponse[],
    itinerary: [] as TravelItineraryItem[],
    loading: false,
    /** 数据加载失败原因；为空表示正常 */
    loadError: '' as string,
  }),
  getters: {
    /** 当前用户参与的旅行提案（我发起的 + 我已接受的），用于个人日历同步 */
    myTrips(state): TravelProposal[] {
      const uid = useAuthStore().uid
      if (!uid) return []
      return state.proposals.filter((p) => {
        if (p.proposer_id === uid) return true
        const resp = state.responses.find(
          (r) => r.proposal_id === p.id && r.user_id === uid,
        )
        return resp?.response === 'accepted'
      })
    },
    /** 旅行日期 → 提案信息映射（用于日历覆盖层渲染） */
    myTripDateMap(state): Record<string, { proposal: TravelProposal; status: string }> {
      const map: Record<string, { proposal: TravelProposal; status: string }> = {}
      for (const p of this.myTrips) {
        const start = new Date(p.start_date)
        const end = new Date(p.end_date)
        for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
          const y = d.getFullYear()
          const m = String(d.getMonth() + 1).padStart(2, '0')
          const day = String(d.getDate()).padStart(2, '0')
          const key = `${y}-${m}-${day}`
          // 同一天可能有多个提案，confirmed 优先
          if (!map[key] || (p.status === 'confirmed' && map[key].status !== 'confirmed')) {
            map[key] = { proposal: p, status: p.status }
          }
        }
      }
      return map
    },
  },
  actions: {
    async loadMyGroups() {
      const uid = useAuthStore().uid
      if (!uid) return
      try {
        const { data: mem, error: memErr } = await db
          .from('group_member')
          .select('group_id')
          .eq('user_id', uid)
        if (memErr) throw memErr
        const ids = ((mem as any[]) || []).map((m) => m.group_id)
        if (!ids.length) {
          this.myGroups = []
          this.loadError = ''
          return
        }
        const { data, error } = await db.from('group_info').select('*').in('id', ids)
        if (error) throw error
        this.myGroups = (data as GroupInfo[]) || []
        this.loadError = ''
      } catch (e) {
        // 数据库不可达时保留上一次的数据，不让页面直接“空掉”
        console.error('[group] 加载我的群组失败', e)
        this.loadError = '群组数据加载失败，请检查网络后重试'
      }
    },
    async create(name: string): Promise<GroupInfo> {
      const uid = useAuthStore().uid
      if (!uid) throw new Error('请先登录')
      let lastError: any = null
      // 邀请码有唯一约束，碰撞（23505）时重试
      for (let attempt = 0; attempt < 3; attempt++) {
        const { data, error } = await db
          .from('group_info')
          .insert({ group_name: name, invite_code: genInviteCode(), owner_id: uid } as any)
          .select()
          .single()
        if (!error && data) {
          const { error: memErr } = await db
            .from('group_member')
            .insert({ group_id: data.id, user_id: uid } as any)
          // 重复成员（历史残留）视为成功
          if (memErr && (memErr as any).code !== '23505') throw memErr
          await this.loadMyGroups()
          return data as GroupInfo
        }
        lastError = error
        if ((error as any)?.code !== '23505') break
      }
      throw lastError || new Error('创建失败')
    },
    // 通过邀请码加入群组：走 SECURITY DEFINER RPC，绕过 RLS（邀请码即凭证）
    async join(code: string): Promise<GroupInfo & { already_member?: boolean }> {
      const authStore = useAuthStore()
      const uid = authStore.uid
      if (!uid) throw new Error('请先登录')
      const { data, error } = await (db as any).rpc('join_group', {
        p_code: code.trim().toUpperCase(),
        p_uid: uid,
        p_nick: authStore.nickname || '',
      })
      if (error || !data) {
        const msg = (error as any)?.message || ''
        if (msg.includes('GROUP_NOT_FOUND')) throw new Error('邀请码无效或群组不存在')
        if (msg.includes('INVALID_CODE')) throw new Error('邀请码格式不正确（应为 6 位）')
        throw new Error(msg || '加入失败')
      }
      await this.loadMyGroups()
      return data as GroupInfo & { already_member?: boolean }
    },
    // 退出群组（适用于加入者）：删除自己在 group_member 的记录
    async quit(groupId: number) {
      const uid = useAuthStore().uid
      if (!uid) return
      const { error } = await db
        .from('group_member')
        .delete()
        .eq('group_id', groupId)
        .eq('user_id', uid)
      if (error) throw error
      await this.loadMyGroups()
    },
    // 删除群组（仅创建者）：删除群信息、成员、忙碌记录后刷新
    async remove(groupId: number) {
      const uid = useAuthStore().uid
      if (!uid) return
      // 仅创建者可删除
      const target = this.myGroups.find((g) => g.id === groupId)
      if (!target || target.owner_id !== uid) {
        throw new Error('只有群主可以删除群组')
      }
      const { error: memErr } = await db
        .from('group_member')
        .delete()
        .eq('group_id', groupId)
      if (memErr) throw memErr
      const { error: infoErr } = await db
        .from('group_info')
        .delete()
        .eq('id', groupId)
      if (infoErr) throw infoErr
      await this.loadMyGroups()
    },
    async loadMembers(groupId: number) {
      const { data: mem } = await db
        .from('group_member')
        .select('user_id')
        .eq('group_id', groupId)
      const uids = ((mem as any[]) || []).map((m) => m.user_id)
      if (!uids.length) {
        this.members = []
        return
      }
      const { data: profs } = await db
        .from('profiles')
        .select('uid, nickname')
        .in('uid', uids)
      const nickMap: Record<string, string> = {}
      for (const p of (profs as any[]) || []) nickMap[p.uid] = p.nickname || ''
      // 名单必须以 group_member 为准来构造：profiles 里查不到的成员（未建资料）不能被丢掉，
      // 否则他在 match() 里会被过滤成「不存在」，其忙碌格连同旅程一起从群日历上消失。
      this.members = uids.map((uid) => ({ uid, nickname: nickMap[uid] || '旅人' }))
    },
    // 读取本群成员彼此可见的忙碌格（含真实 schedule_date），
    // 按具体日期聚合到 busyByDay：key=YYYY-MM-DD，value=BusyEntry[]
    // 注意：忙碌格本身是跨群可见的——成员在别的群接受的旅程也会计入，
    // 这样才能在 B 群看到他因 A 群旅程而忙碌；提案明细仍按群隔离。
    async match(groupId: number) {
      const memberUids = this.members.map((m) => m.uid)
      const uidToNick = Object.fromEntries(this.members.map((m) => [m.uid, m.nickname || '旅人']))
      if (!memberUids.length) {
        return { memberCount: 0, busyByDay: {} as Record<string, BusyEntry[]> }
      }
      // 只取本群成员：既避免全表扫描被网关行数上限静默截断，
      // 也让每个群看到的是自己成员的忙碌（含他们从别处带来的旅程）
      const { data } = await db
        .from('schedule_busy')
        .select('user_id, schedule_date, start_min, end_min, source_type, source_id')
        .in('user_id', memberUids)
      // 防御性兜底：以 schedule_date 为唯一权威来源（其推算出的星期若与表内 weekday 不符，
      // 一律以 schedule_date 为准），避免历史误写的 weekday 字段污染聚合结果。
      const busyByDay: Record<string, BusyEntry[]> = {}
      for (const c of (data as any[]) || []) {
        // schedule_date 可能是 Date 或字符串，统一规整为 YYYY-MM-DD
        const ds = fmtDateOnly(c.schedule_date)
        if (!ds) continue
        // 迁移前的遗留行可能没有分钟字段，按「全天」兜底，避免丢掉忙碌
        const start = Number.isFinite(c.start_min) ? Number(c.start_min) : 0
        const end = Number.isFinite(c.end_min) ? Number(c.end_min) : MINUTES_PER_DAY
        ;(busyByDay[ds] ||= []).push({
          uid: c.user_id,
          nickname: uidToNick[c.user_id] || '旅人',
          start,
          end: end > start ? end : MINUTES_PER_DAY,
          sourceType: c.source_type === 'trip' ? 'trip' : 'manual',
          sourceId: c.source_id ?? null,
        })
      }
      return { memberCount: memberUids.length, busyByDay }
    },
    // ---- 旅程日程同步 ----
    // 旅程一经发起/接受，就通过 SECURITY DEFINER RPC 落为参与者的真实日程 + 脱敏忙碌格，
    // 于是这些日期在所有群组里都显示为忙碌；提案本身仍只在本群可见。
    async syncTripBusy(proposalId: number) {
      const { error } = await (db as any).rpc('sync_trip_busy', { p_proposal_id: proposalId })
      if (error) throw error
    },
    async clearTripBusy(proposalId: number) {
      const { error } = await (db as any).rpc('clear_trip_busy', { p_proposal_id: proposalId })
      if (error) throw error
    },
    // ---- 旅行提案 ----
    async loadProposals(groupId: number) {
      const { data, error } = await db.from('travel_proposal').select('*').eq('group_id', groupId).order('create_time', { ascending: false })
      if (error) throw error
      const proposals = (data as TravelProposal[]) || []
      const ids = proposals.map(p => p.id)
      if (!ids.length) {
        this.proposals = []; this.responses = []; this.itinerary = []
        return
      }
      const [responses, itinerary] = await Promise.all([
        db.from('travel_response').select('*').in('proposal_id', ids),
        db.from('travel_itinerary').select('*').in('proposal_id', ids).order('itinerary_date', { ascending: true }).order('sort_order', { ascending: true }),
      ])
      if (responses.error) throw responses.error
      if (itinerary.error) throw itinerary.error
      // Commit one complete snapshot; a failed refresh must not erase the visible plan.
      this.proposals = proposals
      this.responses = (responses.data as TravelResponse[]) || []
      this.itinerary = (itinerary.data as TravelItineraryItem[]) || []
    },
    /**
     * 按提案 id 自足加载（个人提案没有群组，不能走 loadProposals(groupId)）。
     * 只把该提案的数据并入 state（同 id 覆盖，不clear其它提案），
     * 且**不改动 this.members**——群组页仍以群成员为准。
     * 返回本次旅行的参与人列表（发起人 ∪ 已接受者），供工作台使用。
     */
    async loadProposalContext(proposalId: number): Promise<MemberView[]> {
      const { data, error } = await db.from('travel_proposal').select('*').eq('id', proposalId)
      if (error) throw error
      const list = (data as TravelProposal[]) || []
      if (!list.length) throw new Error('未找到这次旅行，或你已不在该旅行中。')
      const proposal = list[0]

      const [responses, itinerary] = await Promise.all([
        db.from('travel_response').select('*').eq('proposal_id', proposalId),
        db
          .from('travel_itinerary')
          .select('*')
          .eq('proposal_id', proposalId)
          .order('itinerary_date', { ascending: true })
          .order('sort_order', { ascending: true }),
      ])
      if (responses.error) throw responses.error
      if (itinerary.error) throw itinerary.error

      const respRows = (responses.data as TravelResponse[]) || []
      this.proposals = [proposal, ...this.proposals.filter((p) => p.id !== proposalId)]
      this.responses = [...respRows, ...this.responses.filter((r) => r.proposal_id !== proposalId)]
      this.itinerary = [
        ...((itinerary.data as TravelItineraryItem[]) || []),
        ...this.itinerary.filter((i) => i.proposal_id !== proposalId),
      ]

      // 参与人 = 发起人 ∪ 已接受者（个人提案没有群成员名单，只能由此派生）
      const uids = Array.from(
        new Set(
          [
            proposal.proposer_id,
            ...respRows.filter((r) => r.response === 'accepted').map((r) => r.user_id),
          ].filter(Boolean) as string[],
        ),
      )
      if (!uids.length) return []
      const { data: profs } = await db.from('profiles').select('uid, nickname').in('uid', uids)
      const nickMap: Record<string, string> = {}
      for (const p of (profs as any[]) || []) nickMap[p.uid] = p.nickname || ''
      return uids.map((uid) => ({ uid, nickname: nickMap[uid] || '旅人' }))
    },
    /** Lightweight global live-travel entry. Does not replace another page's itinerary state. */
    async loadTravelEntry(): Promise<TravelProposal[]> {
      const uid = useAuthStore().uid
      if (!uid) return []
      const [owned, accepted] = await Promise.all([
        db.from('travel_proposal').select('*').eq('proposer_id', uid),
        db.from('travel_response').select('proposal_id').eq('user_id', uid).eq('response', 'accepted'),
      ])
      if (owned.error) throw owned.error
      if (accepted.error) throw accepted.error
      const trips = (owned.data || []) as TravelProposal[]
      const ids = [...new Set(((accepted.data || []) as { proposal_id:number }[]).map(row=>row.proposal_id))].filter(id=>!trips.some(trip=>trip.id===id))
      if (ids.length) {
        const joined = await db.from('travel_proposal').select('*').in('id',ids)
        if (joined.error) throw joined.error
        trips.push(...((joined.data || []) as TravelProposal[]))
      }
      return trips
    },

    // 加载我所有群组的提案（用于首页展示）
    async loadAllMyProposals() {
      const uid = useAuthStore().uid
      if (!uid) {
        this.proposals = []
        this.responses = []
        this.itinerary = []
        return
      }
      const groupIds = this.myGroups.map((g) => g.id!).filter(Boolean)
      try {
        this.proposals = await loadAccessibleProposals(uid, groupIds)
        const ids = this.proposals.map((p) => p.id)
        if (!ids.length) {
          this.responses = []
          this.itinerary = []
          this.loadError = ''
          return
        }
        const { data: resp, error: respErr } = await db
          .from('travel_response')
          .select('*')
          .in('proposal_id', ids)
        if (respErr) throw respErr
        this.responses = (resp as TravelResponse[]) || []
        const { data: iti, error: itiErr } = await db
          .from('travel_itinerary')
          .select('*')
          .in('proposal_id', ids)
          .order('itinerary_date', { ascending: true })
          .order('sort_order', { ascending: true })
        if (itiErr) throw itiErr
        this.itinerary = (iti as TravelItineraryItem[]) || []
        this.loadError = ''
      } catch (e) {
        // 数据库不可达时保留上一次的数据，不让页面直接“空掉”
        console.error('[group] 加载旅行提案失败', e)
        this.loadError = '行程数据加载失败，请检查网络后重试'
      }
    },

    /**
     * 首页数据一次性加载：先用本地缓存秒渲染，再并发拉取最新数据并回写缓存。
     * 相比 loadMyGroups + loadAllMyProposals 的 5 次串行往返，这里压缩成 3 轮且同轮并发。
     */
    async loadHomeData() {
      const uid = useAuthStore().uid
      if (!uid) return
      const cacheKey = `home:${uid}`
      const cached = readCache<{
        myGroups: GroupInfo[]
        proposals: TravelProposal[]
        responses: TravelResponse[]
        itinerary: TravelItineraryItem[]
      }>(cacheKey)

      // 第一步：先用缓存立刻渲染，用户不用等网络
      if (cached) {
        this.myGroups = cached.myGroups || []
        this.proposals = cached.proposals || []
        this.responses = cached.responses || []
        this.itinerary = cached.itinerary || []
      }

      this.loading = true
      try {
        const { data: mem, error: memErr } = await db
          .from('group_member')
          .select('group_id')
          .eq('user_id', uid)
        if (memErr) throw memErr
        const ids = ((mem as any[]) || []).map((m) => m.group_id)

        // 第二步：小队资料、个人旅行与小队提案并发；无小队也要加载个人旅行。
        const [groupRes, proposals] = await Promise.all([
          ids.length
            ? db.from('group_info').select('*').in('id', ids)
            : Promise.resolve({ data: [], error: null }),
          loadAccessibleProposals(uid, ids),
        ])
        if (groupRes.error) throw groupRes.error
        this.myGroups = (groupRes.data as GroupInfo[]) || []
        this.proposals = proposals

        const proposalIds = this.proposals.map((p) => p.id)
        if (proposalIds.length) {
          // 第三步：参与情况与行程安排并发
          const [respRes, itiRes] = await Promise.all([
            db.from('travel_response').select('*').in('proposal_id', proposalIds),
            db
              .from('travel_itinerary')
              .select('*')
              .in('proposal_id', proposalIds)
              .order('itinerary_date', { ascending: true })
              .order('sort_order', { ascending: true }),
          ])
          if (respRes.error) throw respRes.error
          if (itiRes.error) throw itiRes.error
          this.responses = (respRes.data as TravelResponse[]) || []
          this.itinerary = (itiRes.data as TravelItineraryItem[]) || []
        } else {
          this.responses = []
          this.itinerary = []
        }

        writeCache(cacheKey, {
          myGroups: this.myGroups,
          proposals: this.proposals,
          responses: this.responses,
          itinerary: this.itinerary,
        })
        this.loadError = ''
      } catch (e) {
        console.error('[group] 加载首页数据失败', e)
        this.loadError = cached
          ? '数据加载失败，当前显示的是上次缓存的内容'
          : '数据加载失败，请检查网络后重试'
      } finally {
        this.loading = false
      }
    },
    async canEditProposalInfo(proposalId: number): Promise<boolean> {
      const uid = useAuthStore().uid
      if (!uid) return false
      const { data, error } = await db.rpc('cems_can_edit_proposal_info', { p_proposal_id: proposalId })
      if (error) throw error
      return uid === useAuthStore().uid && data === true
    },
    async updateProposalInfo(proposalId: number, expected: ProposalInfo, input: ProposalInfoInput): Promise<TravelProposal> {
      const uid = useAuthStore().uid
      if (!uid) throw new Error('proposal_info_forbidden')
      const info = proposalInfoFromInput(input)
      const { data, error } = await db.rpc('cems_update_proposal_info', {
        p_proposal_id: proposalId, p_expected: expected, p_info: info,
      })
      if (error) throw error
      const saved = data as TravelProposal | null
      if (!saved || Number(saved.id) !== proposalId || typeof saved.destination !== 'string') throw new Error('proposal_info_unconfirmed')
      // A response from a previous account must never populate the current account's state.
      if (uid === useAuthStore().uid) {
        this.proposals = this.proposals.map(p => p.id === proposalId ? { ...p, ...saved } : p)
        clearCache(`home:${uid}`)
      }
      return saved
    },
    async createProposal(payload: {
      groupId: number
      destination: string
      startDate: string
      endDate: string
      estimatedCost: number
      note: string
    }): Promise<TravelProposal> {
      const uid = useAuthStore().uid
      if (!uid) throw new Error('请先登录')
      const { data, error } = await db
        .from('travel_proposal')
        .insert({
          group_id: payload.groupId,
          proposer_id: uid,
          destination: payload.destination.trim(),
          start_date: payload.startDate,
          end_date: payload.endDate,
          estimated_cost: payload.estimatedCost,
          note: payload.note.trim(),
          status: 'pending',
        } as any)
        .select()
        .single()
      if (error) throw error
      // 发起人自己也要占满这些日期，其它群组才看得到他忙碌
      await this.syncTripBusy((data as TravelProposal).id)
      await this.loadProposals(payload.groupId)
      return data as TravelProposal
    },
    /**
     * 创建个人提案（group_id 为空，一人即可成团）。
     * 只把自己并入本地 proposals，不动群组相关状态。
     */
    async createPersonalProposal(payload: {
      destination: string
      startDate: string
      endDate: string
      note?: string
      estimatedCost?: number
    }): Promise<TravelProposal> {
      const uid = useAuthStore().uid
      if (!uid) throw new Error('请先登录')
      const { data, error } = await db
        .from('travel_proposal')
        .insert({
          group_id: null,
          proposer_id: uid,
          destination: payload.destination.trim(),
          start_date: payload.startDate,
          end_date: payload.endDate,
          estimated_cost: payload.estimatedCost ?? 0,
          note: (payload.note || '').trim(),
          status: 'pending',
        } as any)
        .select()
        .single()
      if (error) throw error
      const proposal = data as TravelProposal
      // 自己也要占满这些日期（其它群组会看到他因此忙碌）
      await this.syncTripBusy(proposal.id)
      this.proposals = [proposal, ...this.proposals.filter((p) => p.id !== proposal.id)]
      return proposal
    },
    /** 生成新的提案邀请码（发起人；冲突时重试） */
    async generateProposalInviteCode(proposalId: number): Promise<string> {
      let lastError: unknown = null
      for (let attempt = 0; attempt < 3; attempt++) {
        const code = genInviteCode()
        const { error } = await db
          .from('travel_proposal')
          .update({ invite_code: code } as any)
          .eq('id', proposalId)
        if (!error) {
          const p = this.proposals.find((x) => x.id === proposalId)
          if (p) p.invite_code = code
          return code
        }
        lastError = error
      }
      throw lastError instanceof Error ? lastError : new Error('邀请码生成失败，请重试')
    },
    /** 关闭邀请（清空邀请码） */
    async clearProposalInviteCode(proposalId: number): Promise<void> {
      const { error } = await db
        .from('travel_proposal')
        .update({ invite_code: null } as any)
        .eq('id', proposalId)
      if (error) throw error
      const p = this.proposals.find((x) => x.id === proposalId)
      if (p) p.invite_code = null
    },
    /** 凭邀请码加入他人发起的旅行 */
    async joinProposalByCode(code: string): Promise<{ proposalId: number; already: boolean }> {
      const { data, error } = await (db as any).rpc('join_proposal_by_code', {
        p_code: code.trim().toUpperCase(),
      })
      if (error) throw error
      const res = data as { ok?: boolean; reason?: string; proposal_id?: number; already?: boolean }
      if (!res?.ok) {
        const map: Record<string, string> = {
          NOT_LOGGED_IN: '请先登录',
          INVALID_CODE: '邀请码格式不正确（应为 6 位）',
          PROPOSAL_NOT_FOUND: '没有找到对应的旅行，请核对邀请码',
        }
        throw new Error(map[res?.reason || ''] || '加入失败，请稍后重试')
      }
      return { proposalId: res.proposal_id as number, already: !!res.already }
    },
    async respondProposal(proposalId: number, response: 'accepted' | 'rejected') {
      const uid = useAuthStore().uid
      if (!uid) throw new Error('请先登录')
      // upsert：已存在则更新
      const { error } = await db
        .from('travel_response')
        .upsert(
          { proposal_id: proposalId, user_id: uid, response } as any,
          { onConflict: 'proposal_id,user_id' } as any
        )
      if (error) throw error
      // 接受 → 日程落库；拒绝 → 之前派生的日程一并撤销（RPC 内部先清后建）
      await this.syncTripBusy(proposalId)
      // 刷新响应列表
      const gid = this.proposals.find((p) => p.id === proposalId)?.group_id
      if (gid) await this.loadProposals(gid)
    },
    async cancelProposal(proposalId: number) {
      const uid = useAuthStore().uid
      if (!uid) return
      // 先取 group_id：提案删除后就查不到了
      const gid = this.proposals.find((p) => p.id === proposalId)?.group_id
      const { error } = await db
        .from('travel_proposal')
        .delete()
        .eq('id', proposalId)
        .eq('proposer_id', uid)
      if (error) throw error
      // 撤销所有参与者因此产生的日程与忙碌格
      await this.clearTripBusy(proposalId)
      if (gid) await this.loadProposals(gid)
    },
    // 确认成团：提案人将提案状态从 pending 改为 confirmed
    async confirmProposal(proposalId: number) {
      const uid = useAuthStore().uid
      if (!uid) throw new Error('请先登录')
      const { error } = await db
        .from('travel_proposal')
        .update({ status: 'confirmed' })
        .eq('id', proposalId)
        .eq('proposer_id', uid)
      if (error) throw error
      // 状态变为已成团，同步刷新参与者日程上的备注
      await this.syncTripBusy(proposalId)
      const gid = this.proposals.find((p) => p.id === proposalId)?.group_id
      if (gid) await this.loadProposals(gid)
    },
    // ---- 每日行程 ----
    /**
     * 新增行程条目。
     * @param detail 可选。旅行中模式把 POI 的坐标/评分/营业时间写在这里（`poiToItem()` 产出）；
     *   不传时保持原有行为（纯文本条目）。明细字段统一由 `utils/poiToItem.ts` 定义，避免两处漂移。
     */
    async addItineraryItem(
      proposalId: number,
      date: string,
      category: ItineraryCategory,
      content: string,
      detail?: Record<string, unknown>
    ) {
      const row: Record<string, unknown> = {
        proposal_id: proposalId,
        itinerary_date: date,
        category,
        content: content.trim(),
        sort_order: Date.now() % 10000,
      }
      if (detail && Object.keys(detail).length) {
        row.detail = detail
        row.source = 'ai'
      }
      const { error } = await db.from('travel_itinerary').insert(row as any)
      if (error) throw error
      const gid = this.proposals.find((p) => p.id === proposalId)?.group_id
      if (gid) await this.loadProposals(gid)
      // 个人提案没有群组：上面不会触发重载，这里本提案的行程单独补一次
      else if (this.proposals.some((p) => p.id === proposalId)) await this.loadProposalContext(proposalId)
    },
    /** Apply one reviewed live change and use the returned row as the source of truth. */
    async saveLiveItineraryItem(
      proposalId: number,
      before: TravelItineraryItem | null,
      fields: Partial<Pick<TravelItineraryItem, 'itinerary_date' | 'sort_order' | 'content' | 'category' | 'detail'>>,
    ) {
      const table = db.from('travel_itinerary')
      let result: { data: unknown; error: unknown }
      if (before) {
        const update = table.update(fields).eq('proposal_id', proposalId).eq('id', before.id)
          .eq('itinerary_date', before.itinerary_date).eq('sort_order', before.sort_order)
          .eq('content', before.content).eq('category', before.category)
        result = await (before.detail == null ? update.is('detail', null) : update.eq('detail', JSON.stringify(before.detail))).select('*')
      } else {
        result = await table.insert({ ...fields, proposal_id: proposalId, source: 'agent' }).select('*')
      }
      if (result.error) throw result.error
      const saved = (result.data as TravelItineraryItem[] | null)?.[0]
      if (!saved) throw new Error('行程已变动，或你没有修改权限')
      const index = this.itinerary.findIndex(item => item.id === saved.id)
      if (index < 0) this.itinerary.push(saved)
      else this.itinerary[index] = saved
    },
    async removeItineraryItem(itemId: number) {
      const { error } = await db
        .from('travel_itinerary')
        .delete()
        .eq('id', itemId)
      if (error) throw error
      // 本地移除，避免全量刷新
      this.itinerary = this.itinerary.filter((i) => i.id !== itemId)
    },
    /**
     * 局部更新行程条目（旅行中模式的「到达/跳过/下一站路线」都走这里）。
     *
     * 为什么只更新 `detail` 和日期/顺序而不加列：Phase 1 定的零迁移约束仍在生效，
     * 状态与到下一站的路线都写进既有 `detail` JSONB，旧数据不受影响。
     * @param patch 只会覆盖传入的键，`detail` 为浅合并（避免覆盖 AI 生成的简介/图片）
     */
    async updateItineraryItem(
      itemId: number,
      patch: {
        itinerary_date?: string
        sort_order?: number
        content?: string
        category?: ItineraryCategory
        detail?: Record<string, unknown>
      }
    ) {
      const current = this.itinerary.find((i) => i.id === itemId)
      if (!current) throw new Error('条目不存在，可能已被旅伴删除')
      const row: Record<string, unknown> = {}
      if (patch.itinerary_date !== undefined) row.itinerary_date = patch.itinerary_date
      if (patch.sort_order !== undefined) row.sort_order = patch.sort_order
      if (patch.content !== undefined) row.content = patch.content
      if (patch.category !== undefined) row.category = patch.category
      if (patch.detail) row.detail = { ...(current.detail ?? {}), ...patch.detail }

      const { error } = await db
        .from('travel_itinerary')
        .update(row as any)
        .eq('id', itemId)
      if (error) throw error

      Object.assign(current, row)
    },

    /**
     * 拖拽后持久化行程顺序（同天排序 + 跨天移动）。
     * 逐条更新 itinerary_date / sort_order；失败抛出（由调用方提示并回滚视图）。
     */
    async updateItineraryOrder(
      rows: { id: number; itinerary_date: string; sort_order: number }[]
    ) {
      for (const r of rows) {
        const { error } = await db
          .from('travel_itinerary')
          .update({ itinerary_date: r.itinerary_date, sort_order: r.sort_order } as any)
          .eq('id', r.id)
        if (error) throw error
      }
      // 本地同步，避免全量刷新
      for (const r of rows) {
        const it = this.itinerary.find((i) => i.id === r.id)
        if (it) {
          it.itinerary_date = r.itinerary_date
          it.sort_order = r.sort_order
        }
      }
    },
    /**
     * 补全某提案行程条目的地图坐标（`detail.lat/lon`）。
     * 地图打点依赖坐标，缺失时（LLM 未给出 / 历史数据）会整片空白，这里逐条走地理编码补写。
     * @returns 实际补全成功的条数
     */
    async backfillItineraryCoords(
      proposalId: number,
      onProgress?: (done: number, total: number) => void
    ): Promise<number> {
      const hasCoord = (d: Record<string, any> | null | undefined) =>
        typeof d?.lat === 'number' && typeof d?.lon === 'number'
      const targets = this.itinerary.filter((i) => i.proposal_id === proposalId && !hasCoord(i.detail))
      const destination = this.proposals.find((p) => p.id === proposalId)?.destination || ''
      let filled = 0
      for (let k = 0; k < targets.length; k++) {
        const item = targets[k]
        const detail = (item.detail || {}) as Record<string, any>
        const city = String(detail.day_transport?.city || destination || '')
        const hit = await locatePlace(
          String(detail.name || item.content || ''),
          city,
          String(detail.search_query || '')
        )
        if (hit) {
          const next = {
            ...detail,
            lat: hit.lat,
            lon: hit.lon,
            address: detail.address || hit.address || '',
          }
          const { error } = await db.from('travel_itinerary').update({ detail: next } as any).eq('id', item.id)
          if (!error) {
            item.detail = next
            filled++
          }
        }
        onProgress?.(k + 1, targets.length)
      }
      return filled
    },
    // 更新提案的共享计划链接
    async updateShareLink(proposalId: number, link: string) {
      const { error } = await db
        .from('travel_proposal')
        .update({ share_link: link.trim() })
        .eq('id', proposalId)
      if (error) throw error
      // 本地同步
      const p = this.proposals.find((p) => p.id === proposalId)
      if (p) p.share_link = link.trim()
    },
  },
})

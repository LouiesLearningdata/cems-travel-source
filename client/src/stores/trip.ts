import { defineStore } from 'pinia'
import { db } from '@/utils/cloudbase'
import { useAuthStore } from './auth'
import { FIXED_RATES } from '@/constants'

/** 费用条目（trip_expense） */
export interface TripExpense {
  id?: number
  proposal_id: number
  payer_id: string
  title: string
  category: string
  amount: number
  currency: string
  rate: number
  expense_date: string
  note: string
  create_time?: string
  update_time?: string
  /** 前端组合：分摊明细（非表字段） */
  splits?: TripExpenseSplit[]
}

/** 费用分摊（trip_expense_split） */
export interface TripExpenseSplit {
  id?: number
  expense_id: number
  user_id: string
  share_amount: number
  settled: boolean
}

/** 预订台账（trip_booking） */
export interface TripBooking {
  id?: number
  proposal_id: number
  user_id: string
  type: string
  title: string
  start_time: string
  end_time: string
  location: string
  amount: number | null
  currency: string
  status: string
  detail: Record<string, unknown> | null
  voucher_url: string
  source: string
  create_time?: string
  update_time?: string
}

/** 结算建议（trip_expense_summary） */
export interface ExpenseSummary {
  base_currency: string
  total_cny: number
  net: { user_id: string; net_cny: number }[]
  settlements: { from: string; to: string; amount_cny: number }[]
}

export const useTripStore = defineStore('trip', {
  state: () => ({
    expenses: [] as TripExpense[],
    bookings: [] as TripBooking[],
    summary: null as ExpenseSummary | null,
    timeline: [] as TripBooking[],
    loading: false,
    error: '' as string,
  }),
  actions: {
    /* ---------------- 记账 ---------------- */

    /** 加载某提案的费用 + 分摊 + 结算建议 */
    async loadExpenses(proposalId: number) {
      this.loading = true
      this.error = ''
      try {
        const { data, error } = await db
          .from('trip_expense')
          .select('*')
          .eq('proposal_id', proposalId)
          .order('expense_date', { ascending: true })
        if (error) throw error
        const expenses = ((data as any[]) || []) as TripExpense[]

        const ids = expenses.map((e) => e.id!).filter(Boolean)
        let splits: TripExpenseSplit[] = []
        if (ids.length) {
          const { data: sp, error: spErr } = await db
            .from('trip_expense_split')
            .select('*')
            .in('expense_id', ids)
          if (spErr) throw spErr
          splits = ((sp as any[]) || []) as TripExpenseSplit[]
        }
        for (const e of expenses) {
          e.splits = splits.filter((s) => s.expense_id === e.id)
        }
        this.expenses = expenses
        await this.loadSummary(proposalId)
      } catch (e: any) {
        this.error = e?.message || '费用加载失败'
        throw e
      } finally {
        this.loading = false
      }
    },

    /**
     * 新增费用 + 分摊。
     * @param splits 分摊明细（share_amount 与费用同币种）；未提供时按参与人平分。
     */
    async addExpense(
      payload: {
        proposal_id: number
        title: string
        category: string
        amount: number
        currency: string
        expense_date: string
        note?: string
      },
      splits: { user_id: string; share_amount: number }[]
    ) {
      const uid = useAuthStore().uid
      if (!uid) throw new Error('请先登录')
      const rate = FIXED_RATES[payload.currency] ?? 1
      const { data, error } = await db
        .from('trip_expense')
        .insert({
          proposal_id: payload.proposal_id,
          payer_id: uid,
          title: payload.title.trim(),
          category: payload.category,
          amount: payload.amount,
          currency: payload.currency,
          rate,
          expense_date: payload.expense_date,
          note: payload.note || '',
        } as any)
        .select()
        .single()
      if (error) throw error
      const expense = data as TripExpense
      if (splits.length) {
        const rows = splits.map((s) => ({
          expense_id: expense.id,
          user_id: s.user_id,
          share_amount: s.share_amount,
        }))
        const { error: spErr } = await db.from('trip_expense_split').insert(rows as any)
        if (spErr) throw spErr
      }
      await this.loadExpenses(payload.proposal_id)
    },

    async removeExpense(expenseId: number, proposalId: number) {
      const { error } = await db.from('trip_expense').delete().eq('id', expenseId)
      if (error) throw error
      await this.loadExpenses(proposalId)
    },

    /** 标记某分摊已结清 */
    async settleSplit(splitId: number, proposalId: number) {
      const { error } = await db
        .from('trip_expense_split')
        .update({ settled: true } as any)
        .eq('id', splitId)
      if (error) throw error
      await this.loadSummary(proposalId)
      const e = this.expenses.find((x) => x.splits?.some((s) => s.id === splitId))
      if (e?.splits) {
        const s = e.splits.find((x) => x.id === splitId)
        if (s) s.settled = true
      }
    },

    /** 结算建议（RPC） */
    async loadSummary(proposalId: number) {
      const { data, error } = await (db as any).rpc('trip_expense_summary', {
        p_proposal_id: proposalId,
      })
      if (error) {
        // 无费用时函数仍返回；出错时降级为空
        this.summary = null
        return
      }
      this.summary = data as ExpenseSummary
    },

    /* ---------------- 预订台账 ---------------- */

    async loadBookings(proposalId: number) {
      const { data, error } = await db
        .from('trip_booking')
        .select('*')
        .eq('proposal_id', proposalId)
        .order('start_time', { ascending: true })
      if (error) throw error
      this.bookings = ((data as any[]) || []) as TripBooking[]
    },

    /** 新增/更新预订（按 id 判断） */
    async saveBooking(payload: TripBooking) {
      const uid = useAuthStore().uid
      if (!uid) throw new Error('请先登录')
      if (payload.id) {
        const { error } = await db
          .from('trip_booking')
          .update({ ...payload, update_time: new Date().toISOString() } as any)
          .eq('id', payload.id)
        if (error) throw error
      } else {
        const { error } = await db
          .from('trip_booking')
          .insert({ ...payload, user_id: uid } as any)
        if (error) throw error
      }
      await this.loadBookings(payload.proposal_id)
    },

    async removeBooking(id: number, proposalId: number) {
      const { error } = await db.from('trip_booking').delete().eq('id', id)
      if (error) throw error
      await this.loadBookings(proposalId)
    },

    /** 团队汇合时刻表（RPC） */
    async loadTimeline(proposalId: number) {
      const { data, error } = await (db as any).rpc('trip_booking_timeline', {
        p_proposal_id: proposalId,
      })
      if (error) {
        this.timeline = []
        return
      }
      this.timeline = (data as TripBooking[]) || []
    },
  },
})

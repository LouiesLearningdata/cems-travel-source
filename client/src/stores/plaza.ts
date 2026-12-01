import { defineStore } from 'pinia'
import { db } from '@/utils/cloudbase'
import { useAuthStore } from './auth'

export interface SocialLink {
  platform: string
  url: string
}

export interface PlazaAuthor {
  uid: string
  nickname: string
  bio: string
  social_links: SocialLink[]
}

export interface TravelPost {
  id: number
  author_id: string
  slogan: string
  destination: string
  region: string
  start_date: string
  end_date: string
  days: number
  budget_per_person: number
  currency: string
  headcount: number
  note: string
  status: 'open' | 'closed'
  view_count: number
  create_time: string
  update_time: string
  author?: PlazaAuthor
  interest_count: number
  my_interest: string
  is_author: boolean
}

export interface PostInterest {
  user_id: string
  nickname: string
  message: string
  create_time: string
}

/** 发布/编辑招募帖的表单数据 */
export interface PostDraft {
  slogan: string
  destination: string
  region: string
  dateRange: [string, string] | null
  budget_per_person: number
  currency: string
  headcount: number
  note: string
}

export type PlazaSort = 'latest' | 'hot' | 'departure' | 'budget_asc' | 'budget_desc'

export const PLAZA_REGIONS = ['不限', '亚洲', '欧洲', '北美洲', '南美洲', '大洋洲', '非洲', '中东', '南北极'] as const

export const PLAZA_SORTS: { key: PlazaSort; label: string }[] = [
  { key: 'latest', label: '最新发布' },
  { key: 'hot', label: '最受欢迎' },
  { key: 'departure', label: '出发最近' },
  { key: 'budget_asc', label: '预算从低到高' },
  { key: 'budget_desc', label: '预算从高到低' },
]

export const CURRENCIES: { code: string; symbol: string; label: string }[] = [
  { code: 'CNY', symbol: '¥', label: '人民币 CNY' },
  { code: 'EUR', symbol: '€', label: '欧元 EUR' },
  { code: 'USD', symbol: '$', label: '美元 USD' },
  { code: 'GBP', symbol: '£', label: '英镑 GBP' },
  { code: 'JPY', symbol: '¥', label: '日元 JPY' },
  { code: 'HKD', symbol: 'HK$', label: '港币 HKD' },
]

export const SOCIAL_PLATFORMS: { key: string; label: string; icon: string; color: string; placeholder: string }[] = [
  { key: 'xiaohongshu', label: '小红书', icon: '📕', color: '#FF2442', placeholder: 'https://www.xiaohongshu.com/user/profile/...' },
  { key: 'wechat', label: '微信', icon: '💬', color: '#07C160', placeholder: 'https://… 微信名片/公众号链接' },
  { key: 'weibo', label: '微博', icon: '🌐', color: '#E6162D', placeholder: 'https://weibo.com/...' },
  { key: 'douyin', label: '抖音', icon: '🎵', color: '#111111', placeholder: 'https://www.douyin.com/user/...' },
  { key: 'instagram', label: 'Instagram', icon: '📷', color: '#C13584', placeholder: 'https://www.instagram.com/...' },
  { key: 'twitter', label: 'X', icon: '🐦', color: '#1DA1F2', placeholder: 'https://x.com/...' },
  { key: 'other', label: '其他', icon: '🔗', color: '#717171', placeholder: 'https://…' },
]

/** 区域对应的封面 emoji，卡片头部用作视觉锚点 */
export const REGION_EMOJI: Record<string, string> = {
  不限: '🌍',
  亚洲: '🏯',
  欧洲: '🏰',
  北美洲: '🗽',
  南美洲: '🌵',
  大洋洲: '🏄',
  非洲: '🦁',
  中东: '🕌',
  南北极: '🐧',
}

export function currencySymbol(code: string): string {
  return CURRENCIES.find((c) => c.code === code)?.symbol || '¥'
}

export function platformMeta(key: string) {
  return SOCIAL_PLATFORMS.find((p) => p.key === key) || SOCIAL_PLATFORMS[SOCIAL_PLATFORMS.length - 1]
}

/** 把 RPC 返回的原始行规整成前端类型（数值/数组都可能以字符串回来） */
function normalizePost(row: any): TravelPost {
  const links = Array.isArray(row?.author?.social_links) ? row.author.social_links : []
  return {
    ...row,
    budget_per_person: Number(row?.budget_per_person ?? 0),
    headcount: Number(row?.headcount ?? 2),
    days: Number(row?.days ?? 0),
    view_count: Number(row?.view_count ?? 0),
    interest_count: Number(row?.interest_count ?? 0),
    my_interest: row?.my_interest || '',
    is_author: !!row?.is_author,
    author: row?.author
      ? {
          uid: row.author.uid || row.author_id,
          nickname: row.author.nickname || '旅人',
          bio: row.author.bio || '',
          social_links: links.filter((l: SocialLink) => !!l?.url),
        }
      : undefined,
  }
}

/** 统一处理 RPC 返回：失败抛带原因的 Error */
function unwrap(res: any): any {
  const data = res?.data
  const error = res?.error
  if (error) throw error
  if (data && typeof data === 'object' && data.ok === false) {
    throw new Error(REASON_TEXT[data.reason as string] || data.reason || '操作失败')
  }
  return data
}

export async function readPlazaProfile(uid: string): Promise<{ bio: string; links: SocialLink[] }> {
  const result = await db.from('profiles').select('bio,social_links').eq('uid', uid)
  if (result.error) throw result.error
  const row = result.data?.[0] as { bio?: string; social_links?: SocialLink[] } | undefined
  return {
    bio: row?.bio || '',
    links: Array.isArray(row?.social_links) ? row.social_links.filter(link => !!link?.url) : [],
  }
}

export async function writePlazaProfile(bio: string, links: SocialLink[]): Promise<{ bio: string; links: SocialLink[] }> {
  const data = unwrap(await db.rpc('plaza_update_profile_ext', {
    p_bio: bio,
    p_social_links: links.filter(link => !!link.url),
  }))
  return { bio: data?.bio ?? bio, links: Array.isArray(data?.social_links) ? data.social_links : links }
}

const REASON_TEXT: Record<string, string> = {
  NOT_AUTHED: '请先登录',
  NOT_FOUND: '这条招募不存在或已被删除',
  NOT_FOUND_OR_NOT_OWNER: '只能操作自己发布的招募',
  SELF_POST: '不能对自己发布的招募感兴趣',
  EMPTY_SLOGAN: '请填写旅行 slogan',
  EMPTY_DESTINATION: '请填写预期目的地',
  BAD_DATE_RANGE: '出行时间不合法',
  BAD_BUDGET: '人均预算不能为负数',
  BAD_STATUS: '状态不合法',
}

export const usePlazaStore = defineStore('plaza', {
  state: () => ({
    posts: [] as TravelPost[],
    myPosts: [] as TravelPost[],
    total: 0,
    loading: false,
    loadingMore: false,
    loadError: '' as string,
    submitting: false,
    // ---- 筛选条件 ----
    keyword: '' as string,
    region: '不限' as string,
    budgetMin: null as number | null,
    budgetMax: null as number | null,
    dateFrom: '' as string,
    dateTo: '' as string,
    sort: 'latest' as PlazaSort,
    // ---- 我的资料（发布时预填并回写） ----
    myBio: '' as string,
    mySocialLinks: [] as SocialLink[],
  }),

  getters: {
    hasMore(state): boolean {
      return state.posts.length < state.total
    },
    filterActive(state): boolean {
      return (
        !!state.keyword.trim() ||
        (state.region !== '不限' && !!state.region) ||
        state.budgetMin !== null ||
        state.budgetMax !== null ||
        !!state.dateFrom ||
        !!state.dateTo
      )
    },
  },

  actions: {
    /** 拉取广场列表；reset=true 时从头开始（换筛选条件），否则追加（加载更多） */
    async loadFeed(reset = true) {
      if (this.loading || this.loadingMore) return
      if (reset) {
        this.loading = true
      } else {
        this.loadingMore = true
      }
      const offset = reset ? 0 : this.posts.length
      try {
        const data = unwrap(
          await (db as any).rpc('plaza_list_posts', {
            p_keyword: this.keyword.trim() || null,
            p_region: this.region || null,
            p_budget_min: this.budgetMin,
            p_budget_max: this.budgetMax,
            p_date_from: this.dateFrom || null,
            p_date_to: this.dateTo || null,
            p_sort: this.sort,
            p_limit: 24,
            p_offset: offset,
          }),
        )
        const rows = (data?.posts || []).map(normalizePost)
        this.total = Number(data?.total ?? 0)
        this.posts = reset ? rows : [...this.posts, ...rows]
        this.loadError = ''
      } catch (e: any) {
        console.error('[plaza] 加载广场失败', e)
        this.loadError = e?.message || '广场数据加载失败，请检查网络后重试'
        if (reset) this.posts = []
      } finally {
        this.loading = false
        this.loadingMore = false
      }
    },

    async loadMore() {
      await this.loadFeed(false)
    },

    async loadMyPosts() {
      try {
        const data = unwrap(await (db as any).rpc('plaza_my_posts'))
        this.myPosts = (data?.posts || []).map(normalizePost)
      } catch (e: any) {
        console.error('[plaza] 加载我的发布失败', e)
        this.myPosts = []
      }
    },

    /** 读取我的个人介绍 + 社交链接，用于发布表单预填 */
    async loadMyProfileExt() {
      const uid = useAuthStore().uid
      if (!uid) return
      try {
        const { bio, links } = await readPlazaProfile(uid)
        if (uid !== useAuthStore().uid) return
        this.myBio = bio
        this.mySocialLinks = links
      } catch {
        // 没有资料行时保持空值，不影响发布
      }
    },

    async saveMyProfileExt(bio: string, links: SocialLink[]) {
      const profile = await writePlazaProfile(bio || '', links)
      this.myBio = profile.bio
      this.mySocialLinks = profile.links
      return true
    },

    async createPost(draft: PostDraft, bio: string, links: SocialLink[]) {
      this.submitting = true
      try {
        const data = unwrap(
          await (db as any).rpc('plaza_create_post', {
            p_slogan: draft.slogan,
            p_destination: draft.destination,
            p_region: draft.region,
            p_start_date: draft.dateRange?.[0] || null,
            p_end_date: draft.dateRange?.[1] || null,
            p_budget_per_person: draft.budget_per_person,
            p_currency: draft.currency,
            p_headcount: draft.headcount,
            p_note: draft.note,
            p_bio: bio,
            p_social_links: links.filter((l) => !!l.url),
          }),
        )
        this.myBio = bio
        this.mySocialLinks = links.filter((l) => !!l.url)
        return Number(data?.id)
      } finally {
        this.submitting = false
      }
    },

    async updatePost(id: number, draft: PostDraft) {
      this.submitting = true
      try {
        unwrap(
          await (db as any).rpc('plaza_update_post', {
            p_post_id: id,
            p_slogan: draft.slogan,
            p_destination: draft.destination,
            p_region: draft.region,
            p_start_date: draft.dateRange?.[0] || null,
            p_end_date: draft.dateRange?.[1] || null,
            p_budget_per_person: draft.budget_per_person,
            p_currency: draft.currency,
            p_headcount: draft.headcount,
            p_note: draft.note,
          }),
        )
        return true
      } finally {
        this.submitting = false
      }
    },

    async setPostStatus(id: number, status: 'open' | 'closed') {
      unwrap(await (db as any).rpc('plaza_set_post_status', { p_post_id: id, p_status: status }))
      return true
    },

    async deletePost(id: number) {
      unwrap(await (db as any).rpc('plaza_delete_post', { p_post_id: id }))
      this.posts = this.posts.filter((p) => p.id !== id)
      this.myPosts = this.myPosts.filter((p) => p.id !== id)
      return true
    },

    /** 返回切换后的状态：interested / withdrawn */
    async toggleInterest(postId: number, message: string) {
      const data = unwrap(
        await (db as any).rpc('plaza_toggle_interest', {
          p_post_id: postId,
          p_message: message || '',
        }),
      )
      const status = String(data?.status || '')
      const count = Number(data?.interest_count ?? 0)
      const patch = (p: TravelPost) => {
        if (p.id !== postId) return p
        return {
          ...p,
          interest_count: count,
          my_interest: status === 'interested' ? 'interested' : '',
        }
      }
      this.posts = this.posts.map(patch)
      this.myPosts = this.myPosts.map(patch)
      return { status, count }
    },

    async getPostDetail(id: number) {
      const data = unwrap(await (db as any).rpc('plaza_get_post', { p_post_id: id }))
      return {
        post: normalizePost(data?.post),
        interests: (data?.interests || []) as PostInterest[],
        isAuthor: !!data?.is_author,
      }
    },

    resetFilters() {
      this.keyword = ''
      this.region = '不限'
      this.budgetMin = null
      this.budgetMax = null
      this.dateFrom = ''
      this.dateTo = ''
      this.sort = 'latest'
    },
  },
})

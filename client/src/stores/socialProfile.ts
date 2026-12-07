import { db } from '@/utils/cloudbase'

/** Bio and social links shown on the profile page (columns `bio` / `social_links` of `profiles`). */
export interface SocialLink {
  platform: string
  url: string
}

export const SOCIAL_PLATFORMS: { key: string; label: string; icon: string; color: string; placeholder: string }[] = [
  { key: 'xiaohongshu', label: '小红书', icon: '📕', color: '#FF2442', placeholder: 'https://www.xiaohongshu.com/user/profile/...' },
  { key: 'wechat', label: '微信', icon: '💬', color: '#07C160', placeholder: 'https://… 微信名片/公众号链接' },
  { key: 'weibo', label: '微博', icon: '🌐', color: '#E6162D', placeholder: 'https://weibo.com/...' },
  { key: 'douyin', label: '抖音', icon: '🎵', color: '#111111', placeholder: 'https://www.douyin.com/user/...' },
  { key: 'instagram', label: 'Instagram', icon: '📷', color: '#C13584', placeholder: 'https://www.instagram.com/...' },
  { key: 'twitter', label: 'X', icon: '🐦', color: '#1DA1F2', placeholder: 'https://x.com/...' },
  { key: 'other', label: '其他', icon: '🔗', color: '#717171', placeholder: 'https://…' },
]

export function platformMeta(key: string) {
  return SOCIAL_PLATFORMS.find((p) => p.key === key) || SOCIAL_PLATFORMS[SOCIAL_PLATFORMS.length - 1]
}

export async function readSocialProfile(uid: string): Promise<{ bio: string; links: SocialLink[] }> {
  const result = await db.from('profiles').select('bio,social_links').eq('uid', uid)
  if (result.error) throw result.error
  const row = result.data?.[0] as { bio?: string; social_links?: SocialLink[] } | undefined
  return {
    bio: row?.bio || '',
    links: Array.isArray(row?.social_links) ? row.social_links.filter(link => !!link?.url) : [],
  }
}

/** Saved through the database RPC `plaza_update_profile_ext` (name kept from the retired travel plaza). */
export async function writeSocialProfile(bio: string, links: SocialLink[]): Promise<{ bio: string; links: SocialLink[] }> {
  const res: any = await db.rpc('plaza_update_profile_ext', { p_bio: bio, p_social_links: links.filter(link => !!link.url) })
  if (res?.error) throw res.error
  const data = res?.data
  if (data && typeof data === 'object' && data.ok === false) throw new Error(data.reason === 'NOT_AUTHED' ? '请先登录' : data.reason || '操作失败')
  return { bio: data?.bio ?? bio, links: Array.isArray(data?.social_links) ? data.social_links : links }
}

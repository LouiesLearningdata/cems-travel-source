import { useRouter } from 'vue-router'
import { ElMessageBox } from 'element-plus'
import { useAuthStore } from '@/stores/auth'
import { t, locale } from '@/i18n'

/**
 * 登录守卫
 *
 * 产品策略：首页、探索目的地和本地旅行规划对游客开放（首页无个人数据），
 * 涉及个人数据的操作（排期、群组、发布招募等）必须先登录。
 *
 * requireAuth(action) 在未登录时弹出确认框：
 *  - 确认 → 跳登录页，并带上 redirect 以便登录后回到原页面
 *  - 取消 → 停留在当前页继续浏览
 * 返回 boolean 表示是否已登录（调用方据此决定是否继续执行后续逻辑）。
 */
export function useAuthGuard() {
  const authStore = useAuthStore()
  const router = useRouter()

  /** 跳登录页，并记住当前页面用于回跳 */
  function goLogin() {
    const current = router.currentRoute.value
    const fullPath = current?.fullPath || ''
    if (fullPath && !fullPath.startsWith('/auth')) {
      router.push({ path: '/auth', query: { redirect: fullPath } })
    } else {
      router.push('/auth')
    }
  }

  /**
   * @param action 操作名称，用于提示文案，如「查看排期」
   * @returns 是否已登录
   */
  async function requireAuth(action = '这个操作', redirect?: string): Promise<boolean> {
    if (authStore.isAuthed) return true
    try {
      await ElMessageBox.confirm(
        locale.value === 'en-US' ? `Sign in to ${action}. Your calendar and group trips will be synchronized after signing in.` : `${action}需要登录后才能使用。登录后即可同步你的日程和群组旅行。`,
        t('需要登录', 'Sign in required'),
        {
          confirmButtonText: t('去登录', 'Sign in'),
          cancelButtonText: t('再逛逛', 'Keep exploring'),
          type: 'warning',
        },
      )
      if (redirect) router.push({ path: '/auth', query: { redirect } })
      else goLogin()
    } catch {
      // 用户选择继续浏览，不做跳转
    }
    return false
  }

  return { requireAuth, goLogin }
}

import { defineStore } from 'pinia'
import { auth, db } from '@/utils/cloudbase'
import { clearCache } from '@/utils/cache'
import { beginGoogleLogin, clearGoogleLogin, clearOAuthQuery, googleOAuthCallback, readGoogleLogin } from '@/utils/googleOAuth'
import { canonicalLocalLogin } from '@/utils/googleLoginOrigin'
import { localTest } from '@/utils/localTest'
import { EmailVerificationFlow } from '@/utils/emailVerification'

function extractUid(session: any): string {
  const u = session?.user
  if (u?.is_anonymous) return ''
  return u?.id || u?.uid || ''
}

const emailVerification = new EmailVerificationFlow({
  signUp: args => auth.signUp(args),
  signInWithOtp: email => auth.signInWithOtp({ email, options: { shouldCreateUser: false } }),
  resetPasswordForEmail: email => auth.resetPasswordForEmail(email),
})

export const useAuthStore = defineStore('auth', {
  state: () => ({
    uid: '' as string,
    nickname: '' as string,
    username: '' as string,
    email: '' as string,
    ready: false as boolean,
  }),
  getters: {
    isAuthed: (s) => !!s.uid,
  },
  actions: {
    // 检查现有会话（不自动匿名登录）
    async ensureSession() {
      try {
        const { data, error } = await auth.getSession()
        if (error) throw error
        this.uid = extractUid(data?.session)
        if (this.uid) await this.loadProfile()
        else this.clearIdentity()
      } catch {
        this.clearIdentity()
      }
      this.ready = true
    },

    clearIdentity() {
      this.uid = ''
      this.nickname = ''
      this.username = ''
      this.email = ''
    },

    async signInForLocalTest(password: string, uid = localTest.uid) {
      if (!localTest.enabled || !(Date.parse(localTest.expiresAt) > Date.now())) throw new Error('本地测试模式尚未启动或已到期')
      const account = localTest.accounts.find(candidate => candidate.uid === uid)
      if (!account) throw new Error('测试账号不在本次允许名单内')
      const { error } = await auth.signInWithPassword({ username: account.username, password })
      if (error) throw new Error('测试账号登录失败，请检查本机保存的密码')
      clearCache()
      await this.ensureSession()
      if (!this.uid || this.uid !== account.uid) {
        await this.signOut()
        throw new Error('测试账号身份不匹配，请重新启动本地测试')
      }
    },

    async signInWithGoogle(redirect: string) {
      const local = canonicalLocalLogin(window.location.href, redirect)
      if (local) { window.location.assign(local); return }
      const attempt = beginGoogleLogin(redirect)
      try {
        const { data, error } = await auth.signInWithOAuth({
          provider: 'google',
          options: {
            redirectTo: new URL(import.meta.env.BASE_URL, window.location.origin).href,
            state: attempt.state,
            skipBrowserRedirect: true,
          },
        })
        if (error) throw error
        if (!data?.url) throw new Error('Google provider did not return a login URL')
        // The SDK stores provider state in this tab's sessionStorage.
        window.location.assign(data.url)
      } catch (error) {
        clearGoogleLogin()
        throw error
      }
    },

    async completeGoogleLogin(): Promise<string> {
      const attempt = readGoogleLogin()
      try {
        if (!attempt || !googleOAuthCallback?.state || googleOAuthCallback.state !== attempt.state) {
          throw new Error('OAuth state 校验失败或已过期')
        }
        if (googleOAuthCallback.error) throw new Error(googleOAuthCallback.error)
        if (!googleOAuthCallback.code) throw new Error('OAuth code missing')
        // Do not infer success from a previously signed-in account's session.
        const { data, error } = await auth.verifyOAuth({
          provider: 'google', code: googleOAuthCallback.code, state: attempt.state,
        })
        if (error) throw error
        const uid = extractUid(data?.session)
        if (!uid) throw new Error('Google login returned no authenticated session')
        clearCache()
        this.clearIdentity()
        this.uid = uid
        this.ready = true
        await this.loadProfile()
        if (this.nickname) void this.syncProfile()
        return attempt.redirect
      } finally {
        clearGoogleLogin()
        clearOAuthQuery()
      }
    },

    // 加载用户资料（昵称、邮箱）
    // 只 await 认证侧数据；数据库侧走后台任务，避免数据库不可达时拖慢登录
    async loadProfile() {
      if (!this.uid) return
      const uid = this.uid
      // 优先从 CloudBase Auth 读取
      try {
        const { data } = await auth.getUser()
        const u = data?.user
        if (u && this.uid === uid) {
          this.email = u.email || ''
          this.username = u.email || u.username || ''
          this.nickname = u.user_metadata?.nickName || u.user_metadata?.name || ''
        }
      } catch {
        // getUser 失败时容错
      }
      // 兼容旧数据：从 profiles 表补昵称（后台执行，结果回来后再覆盖）
      void this.loadNicknameFromDb()
    },

    // 从 profiles 表补昵称；失败或超时都不影响已登录状态
    async loadNicknameFromDb() {
      const uid = this.uid
      if (!uid) return
      try {
        const { data: rows } = await db
          .from('profiles')
          .select('nickname')
          .eq('uid', uid)
        const dbNick = (rows && (rows as any[])[0]?.nickname) || ''
        if (dbNick && this.uid === uid) this.nickname = dbNick
      } catch {
        // 表不存在或数据库不可达时容错
      }
    },

    // 同步昵称到 profiles 表（RLS 兼容）
    async syncProfile() {
      if (!this.uid) return
      try {
        await db.from('profiles').upsert({ uid: this.uid, nickname: this.nickname })
      } catch {
        // 表不存在时容错
      }
    },

    // 注册请求携带密码；验证码回调完成邮箱验证与登录。
    async sendSignUpCode(email: string, nickname: string, password: string) {
      await emailVerification.send(email, 'register', nickname, password)
    },

    // 注册：验证邮箱验证码，完成注册（密码已在 sendSignUpCode 时传入）
    async confirmSignUp(token: string) {
      const verified = await emailVerification.confirm(token, 'register')
      await this.finishEmailSession(verified.email)
      if (!this.nickname && verified.nickname) this.nickname = verified.nickname
      if (this.nickname) void this.syncProfile()
    },

    async sendEmailLoginCode(email: string) { await emailVerification.send(email, 'login') },
    async confirmEmailLogin(token: string) {
      const verified = await emailVerification.confirm(token, 'login')
      await this.finishEmailSession(verified.email)
    },
    cancelEmailVerification() { emailVerification.cancel() },
    async finishEmailSession(email: string) {
      const { data, error } = await auth.getSession()
      const uid = extractUid(data?.session)
      if (error || !uid || String(data?.session?.user?.email || '').trim().toLowerCase() !== email.trim().toLowerCase()) throw new Error('EMAIL_SESSION_REQUIRED')
      clearCache()
      this.clearIdentity()
      this.uid = uid
      this.ready = true
      await this.loadProfile()
    },

    // 找回密码：向邮箱发送 RECOVERY 用途的验证码
    async sendResetCode(email: string) {
      await emailVerification.sendReset(email)
    },

    // 找回密码：校验验证码并设置新密码。
    // 成功后不会自动登录，需回到登录页用新密码登录。
    async confirmResetPassword(code: string, newPassword: string) {
      await emailVerification.confirmReset(code, newPassword)
    },

    // 登录：邮箱 + 密码
    async signIn(email: string, password: string) {
      emailVerification.cancel()
      const { error } = await auth.signInWithPassword({ email: email.trim().toLowerCase(), password })
      if (error) throw error
      await this.finishEmailSession(email)
      if (this.nickname) void this.syncProfile()
    },

    // 设置昵称
    async setNickname(name: string) {
      if (!this.uid) return
      try {
        await auth.updateUser({ nickname: name })
      } catch {
        // updateUser 失败不影响本地
      }
      this.nickname = name
      await this.syncProfile()
    },

    // 登出
    async signOut() {
      emailVerification.cancel()
      const { error } = await auth.signOut()
      if (error) throw error
      // 清空本地缓存，避免下一个账号看到上一个账号的数据
      clearCache()
      this.uid = ''
      this.nickname = ''
      this.username = ''
      this.email = ''
    },
  },
})

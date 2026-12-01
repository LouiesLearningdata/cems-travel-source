export type EmailPurpose = 'register' | 'login'
type Reply = { error?: unknown }
type Verify = (args: { token: string }) => Promise<Reply>
type Reset = (args: { nonce: string; password: string }) => Promise<Reply>
export interface EmailVerificationPorts {
  signUp(args: { email: string; nickname: string; password: string }): Promise<{ data?: { verifyOtp?: Verify } | null; error?: unknown }>
  signInWithOtp(email: string): Promise<{ data?: { verifyOtp?: Verify } | null; error?: unknown }>
  resetPasswordForEmail(email: string): Promise<{ data?: { updateUser?: Reset } | null; error?: unknown }>
}
/** Code callbacks are bound to the email, purpose and latest request, not to mutable form fields. */
export class EmailVerificationFlow {
  private generation = 0
  private pending: { email: string; nickname?: string; purpose: EmailPurpose; verify: Verify; generation: number } | null = null
  private reset: { email: string; verify: Reset; generation: number } | null = null
  constructor(private ports: EmailVerificationPorts) {}
  cancel() { this.generation++; this.pending = null; this.reset = null }
  private current(generation: number) { if (generation !== this.generation) throw new DOMException('Email verification changed', 'AbortError') }
  async send(email: string, purpose: EmailPurpose, nickname = '', password = '') {
    this.cancel(); const own = this.generation, address = email.trim().toLowerCase()
    const result = purpose === 'register' ? await this.ports.signUp({ email: address, nickname, password }) : await this.ports.signInWithOtp(address)
    this.current(own); if (result.error) throw result.error
    const verify = result.data?.verifyOtp
    if (typeof verify !== 'function') throw Error('EMAIL_CODE_UNAVAILABLE')
    this.pending = { email: address, nickname, purpose, verify, generation: own }
  }
  async confirm(token: string, purpose: EmailPurpose) {
    const pending = this.pending
    if (!pending || pending.purpose !== purpose) throw Error('EMAIL_CODE_REQUIRED')
    this.current(pending.generation)
    const result = await pending.verify({ token: token.trim() })
    this.current(pending.generation); if (result.error) throw result.error
    this.pending = null
    return { email: pending.email, nickname: pending.nickname }
  }
  async sendReset(email: string) {
    this.cancel(); const own = this.generation, address = email.trim().toLowerCase()
    const result = await this.ports.resetPasswordForEmail(address)
    this.current(own); if (result.error) throw result.error
    if (typeof result.data?.updateUser !== 'function') throw Error('EMAIL_CODE_UNAVAILABLE')
    this.reset = { email: address, verify: result.data.updateUser, generation: own }
  }
  async confirmReset(token: string, password: string) {
    const pending = this.reset
    if (!pending) throw Error('EMAIL_CODE_REQUIRED')
    const result = await pending.verify({ nonce: token.trim(), password })
    this.current(pending.generation); if (result.error) throw result.error
    this.reset = null
  }
}
export function emailPasswordValid(value: string) {
  return value.length >= 8 && value.length <= 30 && !value.startsWith('/')
    && [/[a-z]/, /[A-Z]/, /\d/, /[!@#$%^&*()|?<>]/].filter(rule => rule.test(value)).length >= 3
}

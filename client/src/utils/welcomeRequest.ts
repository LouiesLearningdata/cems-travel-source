// Keep personal trip details in this tab while OAuth or onboarding is open.
const key = 'cems:welcome-request'

export function saveWelcomeRequest(text: string) {
  const id = crypto.randomUUID()
  sessionStorage.setItem(key, JSON.stringify({ id, text }))
  return '/travel/new?welcome=' + id
}

export function takeWelcomeRequest(id: unknown): string {
  if (typeof id !== 'string') return ''
  try {
    const record = JSON.parse(sessionStorage.getItem(key) || 'null')
    if (record?.id !== id || typeof record.text !== 'string') return ''
    sessionStorage.removeItem(key)
    return record.text
  } catch {
    return ''
  }
}

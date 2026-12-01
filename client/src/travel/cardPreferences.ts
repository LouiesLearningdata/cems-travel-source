import { safeImageUrl } from '../utils/travelMedia'

export interface CardCover { url: string; title: string; page: string }
export interface CardPreference { hidden?: true; cover?: CardCover }
export type CardPreferences = Record<string, CardPreference>
type PreferenceStorage = Pick<Storage, 'getItem' | 'setItem'>
const validKey = (key: string) => /^(proposal|workspace):[A-Za-z0-9-]{1,128}$/.test(key)
export const cardPreferenceKey = (uid: string) => 'cems:trip-cards:v1:' + encodeURIComponent(uid)

export function validCardCover(value: unknown): value is CardCover {
  if (!value || typeof value !== 'object' || !('url' in value) || !('title' in value) || !('page' in value)) return false
  if (typeof value.url !== 'string' || typeof value.title !== 'string' || value.title.length > 200 || typeof value.page !== 'string') return false
  if (/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(value.url) && value.url.length < 700_000) return value.page === ''
  if (!safeImageUrl(value.url)) return false
  try { const page = new URL(value.page); return page.protocol === 'https:' && page.hostname === 'en.wikipedia.org' && page.pathname.startsWith('/wiki/') }
  catch { return false }
}

export function readCardPreferences(storage: PreferenceStorage, uid: string): { items: CardPreferences; error: boolean } {
  if (!uid) return { items: {}, error: false }
  try {
    const raw = storage.getItem(cardPreferenceKey(uid))
    if (!raw) return { items: {}, error: false }
    const value: unknown = JSON.parse(raw)
    if (!value || typeof value !== 'object' || Array.isArray(value)) return { items: {}, error: true }
    const items: CardPreferences = {}
    for (const [key, pref] of Object.entries(value)) {
      if (!validKey(key) || !pref || typeof pref !== 'object') continue
      const next: CardPreference = {}
      if ('hidden' in pref && pref.hidden === true) next.hidden = true
      if ('cover' in pref && validCardCover(pref.cover)) next.cover = pref.cover
      if (next.hidden || next.cover) items[key] = next
    }
    return { items, error: false }
  } catch { return { items: {}, error: true } }
}

/** Personal card display settings; never delete or update a shared trip. */
export function saveCardPreference(storage: PreferenceStorage, uid: string, current: CardPreferences, key: string, change: { hidden?: boolean; cover?: CardCover | null }): CardPreferences {
  if (!uid || !validKey(key) || (change.cover != null && !validCardCover(change.cover))) throw new Error('Invalid card preference')
  const next = { ...current }, entry = { ...next[key] }
  if (change.hidden === true) entry.hidden = true
  if (change.hidden === false) delete entry.hidden
  if (change.cover === null) delete entry.cover
  else if (change.cover) entry.cover = { ...change.cover }
  if (entry.hidden || entry.cover) next[key] = entry
  else delete next[key]
  // Publish the new local state only after persistence succeeds.
  storage.setItem(cardPreferenceKey(uid), JSON.stringify(next))
  return next
}

export async function prepareCardPhoto(file: File): Promise<CardCover> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) throw new Error('Choose a JPG, PNG or WebP image under 10 MB.')
  const source = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = source
    await image.decode()
    const scale = Math.min(1, 1200 / image.naturalWidth, 800 / image.naturalHeight)
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('The image could not be prepared.')
    context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    const cover = { url: canvas.toDataURL('image/jpeg', 0.8), title: file.name.slice(0, 200), page: '' }
    if (!validCardCover(cover)) throw new Error('Choose a smaller image for your cover.')
    return cover
  } finally { URL.revokeObjectURL(source) }
}

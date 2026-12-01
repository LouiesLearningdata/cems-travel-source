/** Shared travel rules. Providers supply facts; these rules never invent live facts. */
export function clone<T>(value:T):T { return JSON.parse(JSON.stringify(value)) as T }
export type DestinationId = 'swiss' | 'barcelona' | 'vienna' | 'custom'
export type Currency = 'EUR' | 'CHF' | 'CNY' | 'GBP' | 'USD'
export type Visibility = 'private' | 'trip'
export interface Source { name: string; url: string; checkedAt: string; kind: 'official' | 'editorial' | 'cems' | 'provider' | 'traveler' }
export interface Place {
  id: string; destination: DestinationId; name: string; localName: string; region: string; base: string
  googlePlaceId?: string
  googlePhoto?: { name:string; authors:{ name:string; url:string }[] }
  description: string; tags: string[]; category: 'nature' | 'culture' | 'mixed'; indoor: boolean
  latitude: number | null; longitude: number | null; coordinateStatus: 'verified' | 'approximate' | 'missing'
  durationMinutes: number; durationBasis: string; seasons: number[]; weatherSensitive: boolean
  source: Source; photo: { url: string; page: string; author: string; license: string } | null
  price: string; opening: string; transport: string; photoSpots: string[]
  status: 'researched_candidate' | 'published'; missing: string[]
}
export interface Stay { id: string; name: string; address: string; base: string; latitude: number | null; longitude: number | null; checkIn: string; checkOut: string; confirmed: boolean }
export type HotelResearch = { checkIn:string; checkOut:string } & (
  { source:'wendao'; text:string } |
  { source:'google'; places:{ id:string; name:string; address:string; url:string }[] } |
  { source:'unavailable' }
)
export interface PlanItem {
  id: string; placeId: string | null; name: string; date: string; start: string; durationMinutes: number
  latitude: number | null; longitude: number | null; locked: boolean; note: string
  reason: string; source: Source; transport: { mode: string; minutes: number | null; basis: string; checkedAt: string }
}
export interface WeatherDay {
  date: string; kind: 'forecast' | 'climate' | 'missing'; min: number | null; max: number | null
  rain: number | null; wind: number | null; code: number | null; source: Source; period: string; note: string
  unavailableReason?: 'past' | 'forecast_window' | 'location' | 'upstream'
}
/** Shared equipment for the group: who brings it and whether it is packed. Only the named owner (when linked to an account) ticks it. */
export interface GroupGearItem { id: string; item: string; owner: string; ownerUid?: string; packed: boolean }
export function validGroupGear(value: unknown): value is GroupGearItem[] {
  return Array.isArray(value) && value.length <= 40 && value.every(entry => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return false
    const g = entry as Record<string, unknown>
    const text = (v: unknown, max: number) => typeof v === 'string' && v.trim().length > 0 && v.length <= max && !/[\r\n]/.test(v)
    return /^[\w:-]{1,64}$/.test(String(g.id)) && text(g.item, 80) && text(g.owner, 60) && typeof g.packed === 'boolean' && (g.ownerUid === undefined || text(g.ownerUid, 128))
      && Object.keys(g).every(key => ['id','item','owner','ownerUid','packed'].includes(key))
  })
}
export interface WeatherReview { id: string; node: string; checkedAt: string; dateVersion: string; days: WeatherDay[]; warnings: string[]; status: 'ready' | 'failed'; error?: string }
export const scheduleTransportModes = ['train', 'flight', 'bus', 'car', 'ferry'] as const
export interface ScheduleDetails {
  transportMode?: typeof scheduleTransportModes[number]
  returnTo?: string
  stayArea?: string
  localTransport?: 'public' | 'car' | 'flexible'
  budgetStyle?: 'economy' | 'balanced' | 'flexible'
  journeyReviewed?: boolean
  placeDays?: Record<string, string>
}
export interface TripData {
  schemaVersion: 2; destination: DestinationId; title: string; startDate: string; endDate: string; timeZone: string
  customDestination?: { city: string; country: string; timeZone: string; latitude: number | null; longitude: number | null }
  travelerCount: number; memberCountConfirmed: boolean; pace: 'relaxed' | 'balanced' | 'active'; budget: number | null
  currency: Currency; interests: string[]; needs: string; departure: string; lodgingMode: 'unbooked' | 'booked' | 'partial'
  selected: Record<string, 'want' | 'must' | 'skip'>; stays: Stay[]; itinerary: PlanItem[]
  candidate: PlanItem[] | null; candidateReason: string; undo: PlanItem[] | null; weather: WeatherReview[]
  notes: string; scheduleDetails?: ScheduleDetails; groupGear?: GroupGearItem[]; assistantCreationId?: string; legacySource?: { type: 'proposal' | 'guest'; id: string; importedAt: string }
}
export interface TripRecord { id: string; owner_id: string; group_id: number | null; version: number; data: TripData; created_at: string; updated_at: string }
export interface RateSnapshot { base: Currency; quote: Currency; rate: number; source: string; sourceUrl: string; asOf: string; fetchedAt: string }
export interface ExpenseDraft { title: string; amount: number | null; currency: Currency | null; date: string; category: string; payer: string; note: string; uncertain: string[]; receiptPath?: string }
export interface Expense extends ExpenseDraft { id: string; amount: number; currency: Currency; rate: RateSnapshot; targetAmount: number; splits: { name: string; amount: number }[] }
export interface Journal { id: string; trip_id: string; author_id: string; date: string; title: string; text: string; place: string; visibility: Visibility; photos: { path: string; caption: string }[] }
export interface ContributionData { name: string; destination: DestinationId; latitude: number; longitude: number; description: string; tags: string[]; sourceUrl: string; photoUrl: string; photoLicense: string; experience: string }
export interface Contribution { id: string; author_id: string; version: number; status: 'draft' | 'submitted' | 'checking' | 'review' | 'returned' | 'rejected' | 'published' | 'withdrawn'; data: ContributionData; agent_report: AgentReport | null; reviewed_version: number | null; reason: string; created_at: string; updated_at: string }
export interface AgentReport { version: number; checkedAt: string; result: 'ready' | 'needs_changes'; facts: string[]; warnings: string[]; sources: Source[]; duplicateIds: string[] }

export const destinationInfo = {
  swiss: { name: '瑞士', local: 'Switzerland', latitude: 47.0502, longitude: 8.3093, timeZone: 'Europe/Zurich', days: 7, currency: 'CHF' as Currency },
  barcelona: { name: '巴塞罗那', local: 'Barcelona', latitude: 41.3874, longitude: 2.1686, timeZone: 'Europe/Madrid', days: 3, currency: 'EUR' as Currency },
  vienna: { name: '维也纳', local: 'Vienna', latitude: 48.2082, longitude: 16.3738, timeZone: 'Europe/Vienna', days: 4, currency: 'EUR' as Currency },
  custom: { name: '欧洲自选城市', local: 'European city', latitude: null, longitude: null, timeZone: 'Europe/Rome', days: 3, currency: 'EUR' as Currency },
} as const
export function datesBetween(start: string, end: string): string[] {
  const valid = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s + 'T12:00:00Z')) && new Date(s + 'T12:00:00Z').toISOString().slice(0, 10) === s
  if (!valid(start) || !valid(end) || end < start) throw new Error('请填写有效的起止日期')
  const result: string[] = []
  for (let t = Date.parse(start + 'T12:00:00Z'); t <= Date.parse(end + 'T12:00:00Z'); t += 86400000) {
    result.push(new Date(t).toISOString().slice(0, 10)); if (result.length > 60) throw new Error('单次旅行最多支持 60 天')
  }
  return result
}
export function localDate(now: Date, timeZone: string): string { return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now) }
export function shiftDate(date: string, days: number): string { return new Date(Date.parse(date + 'T12:00:00Z') + days * 86400000).toISOString().slice(0, 10) }
export function dateVersion(trip: TripData): string { return [trip.destination, trip.startDate, trip.endDate, ...(trip.destination === 'custom' ? [trip.customDestination?.city || '', trip.customDestination?.latitude ?? '', trip.customDestination?.longitude ?? ''] : [])].join(':') }
export function plannedPlaceIds(trip: TripData): Set<string> {
  const stops = trip.itinerary.length ? trip.itinerary : trip.candidate;
  if (stops?.length) return new Set(stops.flatMap(stop => stop.placeId ? [stop.placeId] : []));
  return new Set(Object.entries(trip.selected).filter(([, choice]) => choice === 'want' || choice === 'must').map(([id]) => id));
}
export function weatherNodes(trip: TripData, today: string): { node: string; dueDate: string }[] {
  return [{ node: 'creation', dueDate: today }, { node: 'seven_days', dueDate: shiftDate(trip.startDate, -7) }, { node: 'one_day', dueDate: shiftDate(trip.startDate, -1) }]
    .filter(n => n.node === 'creation' || n.dueDate >= today)
}
export function newTrip(destination: DestinationId, start = '', end = ''): TripData {
  const info = destinationInfo[destination]
  return { schemaVersion: 2, destination, title: info.name + '旅行', startDate: start, endDate: end, timeZone: info.timeZone, travelerCount: 1, memberCountConfirmed: false, pace: 'balanced', budget: null, currency: info.currency, interests: [], needs: '', departure: '', lodgingMode: 'unbooked', selected: {}, stays: [], itinerary: [], candidate: null, candidateReason: '', undo: null, weather: [], notes: '' }
}
export function validScheduleDetails(value: unknown): value is ScheduleDetails {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  return Object.entries(value).every(([key, item]) => {
    if (key === 'placeDays') {
      if (!item || typeof item !== 'object' || Array.isArray(item)) return false
      const days = Object.entries(item)
      return days.length <= 30 && days.every(([id,date]) => /^[\w:-]{1,257}$/.test(id) && typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date))
    }
    if (key === 'transportMode') return scheduleTransportModes.some(mode => mode === item)
    if (key === 'localTransport') return ['public','car','flexible'].includes(String(item))
    if (key === 'budgetStyle') return ['economy','balanced','flexible'].includes(String(item))
    if (key === 'journeyReviewed') return typeof item === 'boolean'
    return (key === 'returnTo' || key === 'stayArea') && typeof item === 'string' && item.trim().length > 0 && item.length <= 120 && !/[\r\n]/.test(item)
  })
}
export function validateTrip(trip: TripData): void {
  datesBetween(trip.startDate, trip.endDate)
  if (!Object.hasOwn(destinationInfo, trip.destination)) throw new Error('目的地无效')
  try { new Intl.DateTimeFormat('en', { timeZone: trip.timeZone }).format() } catch { throw new Error('请填写有效的旅行时区') }
  if (trip.destination === 'custom') {
    const custom = trip.customDestination
    if (!custom?.city.trim() || custom.city.length > 120 || !/^[A-Z]{2}$/.test(custom.country)) throw new Error('请填写欧洲城市与国家代码')
    if ((custom.latitude === null) !== (custom.longitude === null)) throw new Error('请同时填写经纬度，或同时留空')
    if (custom.latitude !== null && (!Number.isFinite(custom.latitude) || Math.abs(custom.latitude) > 90 || custom.longitude === null || !Number.isFinite(custom.longitude) || Math.abs(custom.longitude) > 180)) throw new Error('地点坐标无效')
    if (custom.timeZone !== trip.timeZone) throw new Error('城市与旅行时区需保持一致')
  }
  if (!trip.title.trim() || trip.title.length > 120) throw new Error('旅行名称需为 1–120 个字')
  if (!Number.isInteger(trip.travelerCount) || trip.travelerCount < 1 || trip.travelerCount > 100) throw new Error('实际人数需为 1–100 人')
  if (trip.budget !== null && (!Number.isFinite(trip.budget) || trip.budget < 0)) throw new Error('预算需为非负金额')
  if (trip.scheduleDetails !== undefined && !validScheduleDetails(trip.scheduleDetails)) throw new Error('日程接驳或住宿信息格式不正确')
  if (trip.groupGear !== undefined && !validGroupGear(trip.groupGear)) throw new Error('装备分工格式不正确')
  for (const stay of trip.stays) {
    if (stay.checkOut <= stay.checkIn || stay.checkIn < trip.startDate || stay.checkOut > shiftDate(trip.endDate, 1)) throw new Error('住宿入住/退房日期超出旅行范围')
    if (stay.confirmed && (!stay.name.trim() || !stay.address.trim() || stay.latitude === null || stay.longitude === null)) throw new Error('已订住宿需要名称、地址和实际坐标')
  }
  const fixed = trip.stays.filter(s => s.confirmed)
  for (let i = 0; i < fixed.length; i++) for (let j = i + 1; j < fixed.length; j++) if (fixed[i].checkIn < fixed[j].checkOut && fixed[j].checkIn < fixed[i].checkOut) throw new Error('已订住宿的夜晚不能重叠')
}
export function kmBetween(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }): number {
  const r = Math.PI / 180, dLat = (b.latitude - a.latitude) * r, dLon = (b.longitude - a.longitude) * r
  return 6371 * 2 * Math.atan2(Math.sqrt(Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * r) * Math.cos(b.latitude * r) * Math.sin(dLon / 2) ** 2), Math.sqrt(1 - (Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * r) * Math.cos(b.latitude * r) * Math.sin(dLon / 2) ** 2)))
}
function minutes(time: string): number { if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error('请使用 24 小时时间'); const [h, m] = time.split(':').map(Number); return h * 60 + m }
function hhmm(m: number): string { return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0') }
export function validateItinerary(trip: TripData, items: PlanItem[], previous = trip.itinerary): void {
  const dates = datesBetween(trip.startDate, trip.endDate), ids = new Set<string>()
  for (const old of previous.filter(x => x.locked)) {
    const next = items.find(x => x.id === old.id)
    if (!next || JSON.stringify(next) !== JSON.stringify(old)) throw new Error('调整不能移除或修改锁定项目：' + old.name)
  }
  for (const item of items) {
    if (ids.has(item.id)) throw new Error('行程项目不能重复'); ids.add(item.id)
    if (!dates.includes(item.date) || item.durationMinutes <= 0 || !Number.isFinite(item.durationMinutes)) throw new Error('行程日期或停留时长无效')
    if (minutes(item.start) + item.durationMinutes > 24 * 60) throw new Error('项目超出当天时间：' + item.name)
  }
  for (const date of dates) {
    const day = items.filter(x => x.date === date).sort((a, b) => a.start.localeCompare(b.start))
    for (let i = 1; i < day.length; i++) if (minutes(day[i - 1].start) + day[i - 1].durationMinutes > minutes(day[i].start)) throw new Error(date + ' 的项目时间重叠')
  }
}
export function proposePlan(trip: TripData, places: Place[], now: string, options: { weather?: WeatherDay[] } = {}): { items: PlanItem[]; warnings: string[] } {
  validateTrip(trip)
  const days = datesBetween(trip.startDate, trip.endDate), items = clone(trip.itinerary.filter(x => x.locked))
  const warnings: string[] = [], limit = trip.pace === 'relaxed' ? 2 : trip.pace === 'active' ? 4 : 3
  const selected = places.filter(p => ['want', 'must'].includes(trip.selected[p.id])).sort((a, b) => Number(trip.selected[b.id] === 'must') - Number(trip.selected[a.id] === 'must'))
  const remaining = selected.filter(p => !items.some(i => i.placeId === p.id))
  let lastBase = ''
  for (const date of days) {
    const stay = trip.stays.find(s => s.confirmed && s.checkIn <= date && s.checkOut > date)
    const dayItems = items.filter(i => i.date === date), month = Number(date.slice(5, 7))
    const forecast = options.weather?.find(day => day.date === date && day.kind === 'forecast')
    const rain = (forecast?.rain ?? 0) >= 5
    const anchor = stay?.latitude !== null && stay?.latitude !== undefined && stay.longitude !== null ? { latitude: stay.latitude, longitude: stay.longitude } : null
    let cursor = Math.max(9 * 60, ...dayItems.map(i => minutes(i.start) + i.durationMinutes + 45))
    while (dayItems.length < limit && remaining.length) {
      remaining.sort((a, b) => {
        const score = (p: Place) => (trip.selected[p.id] === 'must' ? -1000 : 0) +
          (rain && p.indoor ? -120 : 0) +
          (anchor && p.latitude !== null && p.longitude !== null ? kmBetween(anchor, { latitude: p.latitude, longitude: p.longitude }) : p.base === lastBase ? -100 : 0)
        return score(a) - score(b)
      })
      const index = remaining.findIndex(p => (!p.seasons.length || p.seasons.includes(month)) && (!anchor || p.latitude === null || p.longitude === null || kmBetween(anchor, { latitude: p.latitude, longitude: p.longitude }) < 110) && cursor + p.durationMinutes <= 18 * 60)
      if (index < 0) break
      const p = remaining.splice(index, 1)[0]
      const item: PlanItem = { id: 'plan-' + p.id + '-' + date, placeId: p.id, name: p.name, date, start: hhmm(cursor), durationMinutes: p.durationMinutes, latitude: p.latitude, longitude: p.longitude, locked: false, note: '', reason: (trip.selected[p.id] === 'must' ? '优先保留必去。' : '') + (stay ? '以已订住宿 ' + stay.name + ' 为基地；' : '按地区聚合，减少换基地；') + p.durationBasis, source: p.source, transport: { mode: '待核实', minutes: null, basis: '交通时刻、运营及票价尚未核实；预留 45 分钟缓冲不代表真实交通用时', checkedAt: now } }
      items.push(item); dayItems.push(item); cursor += p.durationMinutes + 45; lastBase = p.base
    }
  }
  if (remaining.length) warnings.push('以下地点因日期、季节、住宿或天数约束未安排：' + remaining.map(p => p.name).join('、'))
  if (selected.some(p=>!p.seasons.length)) warnings.push('部分地点尚无季节与开放资料，已作为待核实候选预留，不代表旅行当日开放。')
  if (!selected.length) warnings.push('尚未选择地点。请先加入想去清单。')
  if (items.some(i => i.latitude === null)) warnings.push('部分地点缺少坐标，不能据此确认交通可行性。')
  warnings.push('这是待核实的编排草案。生成不等于营业、交通或山区运营已确认。')
  validateItinerary(trip, items)
  return { items: items.sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start)), warnings }
}
export function applyCandidate(trip: TripData): TripData {
  if (!trip.candidate) throw new Error('没有待确认方案')
  validateItinerary(trip, trip.candidate)
  return { ...trip, undo: clone(trip.itinerary), itinerary: clone(trip.candidate), candidate: null, candidateReason: '' }
}
export function undoPlan(trip: TripData): TripData { if (!trip.undo) throw new Error('没有可撤销的变更'); return { ...trip, itinerary: clone(trip.undo), undo: null, candidate: null } }
export function equalSplit(amount: number, names: string[]): { name: string; amount: number }[] {
  if (!Number.isFinite(amount) || amount <= 0 || names.length === 0 || new Set(names).size !== names.length) throw new Error('金额与分摊人无效')
  const cents = Math.round(amount * 100), base = Math.floor(cents / names.length), extra = cents % names.length
  return names.map((name, i) => ({ name, amount: (base + Number(i < extra)) / 100 }))
}
export function confirmExpense(draft: ExpenseDraft, rate: RateSnapshot, names: string[], id: string): Expense {
  if (!draft.title.trim() || draft.amount === null || draft.amount <= 0 || !Number.isFinite(draft.amount) || !draft.currency || !draft.payer.trim()) throw new Error('请确认说明、金额、原币和付款人')
  if (rate.base !== draft.currency || !Number.isFinite(rate.rate) || rate.rate <= 0 || !rate.source || !rate.asOf) throw new Error('需要有效的汇率来源快照')
  datesBetween(draft.date, draft.date)
  const amount = Math.round(draft.amount * 100) / 100
  return { ...draft, amount, currency: draft.currency, uncertain: [], id, rate: clone(rate), targetAmount: Math.round(amount * rate.rate * 100) / 100, splits: equalSplit(amount, names) }
}
export function parseExpenseText(text: string, today: string): ExpenseDraft {
  const matches = [...text.matchAll(/(?:^|\s|[花费了共付用约])([0-9]+(?:\.[0-9]{1,2})?)(?:\s*)(CHF|EUR|CNY|GBP|USD|瑞郎|欧元|人民币|英镑|美元|元|欧)?/gi)]
  const currencies: Record<string, Currency> = { CHF: 'CHF', EUR: 'EUR', CNY: 'CNY', GBP: 'GBP', USD: 'USD', 瑞郎: 'CHF', 欧元: 'EUR', 人民币: 'CNY', 英镑: 'GBP', 美元: 'USD', 元: 'CNY', 欧: 'EUR' }
  const match = matches.length === 1 ? matches[0] : null
  const currencyMatch = text.match(/CHF|EUR|CNY|GBP|USD|瑞郎|欧元|人民币|英镑|美元|元|欧/i)?.[0]
  return { title: text.trim().slice(0, 160), amount: match ? Number(match[1]) : null, currency: currencyMatch ? currencies[currencyMatch.toUpperCase()] ?? currencies[currencyMatch] ?? null : null, date: today, category: /饭|餐|咖啡/.test(text) ? '餐饮' : /车|交通|机票/.test(text) ? '交通' : /酒店|住宿/.test(text) ? '住宿' : '其他', payer: '', note: '', uncertain: ['请检查识别结果', ...(!match ? ['金额不明确'] : []), ...(!currencyMatch ? ['币种不明确'] : [])] }
}
export function safeShare(trip: TripData, title: string, author: string, now: string) {
  return { title, destination: trip.destination, author, publishedAt: now, source: 'CEMS 同学分享', days: datesBetween(trip.startDate, trip.endDate).length, itinerary: trip.itinerary.map(i => ({ name: i.name, day: datesBetween(trip.startDate, trip.endDate).indexOf(i.date) + 1, durationMinutes: i.durationMinutes, source: i.source })), note: '作者选择分享的路线版本；不包含住宿地址、费用、收据、私人备注、日记或照片。' }
}

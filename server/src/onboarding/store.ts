import { randomUUID } from 'node:crypto'
import { blankOnboarding, checkOnboardingStep, parseOnboarding, schoolKey, type OnboardingProfile, type OnboardingRecord } from '../../shared/onboarding.js'
import { newSemester, parseSemester, type SemesterProfile, type SemesterRecord } from '../../shared/semester.js'
import type { UserRpc } from './exchange-ideas/availability.js'

/**
 * First-run onboarding for the signed-in user. Every read and write goes through the user's own
 * database functions (cems_onboarding_*), so the live site and the local preview share this code.
 * Each write carries the version it started from; a stale version fails with VERSION_CONFLICT.
 */
interface Row { version: number; profile: OnboardingProfile; step: number; confirmed_steps: number[]; completed_at: string | null; semester_id: string | null; community_group_id: number | null }
const project = (r: Row | null | undefined, required = true): OnboardingRecord => r
  ? { version: r.version, profile: parseOnboarding(r.profile), step: r.step, confirmedSteps: r.confirmed_steps, completedAt: r.completed_at, semesterId: r.semester_id, communityGroupId: r.community_group_id, required }
  : { version: 0, profile: blankOnboarding(), step: 0, confirmedSteps: [], completedAt: null, semesterId: null, communityGroupId: null, required }

interface Put { expected: number; profile: OnboardingProfile; step: number; confirmed: number[]; semesterId: string | null; groupId: number | null; completed: boolean; timeZone?: string }

export function onboardingStore(rpc: UserRpc) {
  async function current() {
    const value = await rpc<{ row: Row | null; required: boolean }>('cems_onboarding_get')
    return { row: value?.row ?? null, required: value?.required !== false }
  }
  const put = async (p: Put) => rpc<Row>('cems_onboarding_put', {
    p_expected: p.expected, p_profile: p.profile, p_step: p.step, p_confirmed: p.confirmed,
    p_semester_id: p.semesterId, p_group_id: p.groupId, p_completed: p.completed, p_timezone: p.timeZone ?? null,
  })
  async function load() { const { row, required } = await current(); return project(row, required) }

  async function save(raw: unknown, step: number, version: number, confirm = true) {
    const profile = parseOnboarding(raw)
    if (!Number.isInteger(step) || step < 0 || step > 4) throw Error('INVALID_STEP')
    if (confirm) checkOnboardingStep(profile, step)
    const { row: before } = await current()
    if ((before?.version || 0) !== version) throw Error('VERSION_CONFLICT')
    // Steps are shown in a fixed order with optional ones in between; saving one never un-confirms another.
    const confirmed = before?.confirmed_steps.filter(s => s !== step) || []
    if (confirm) confirmed.push(step)
    const groupId = before && schoolKey(before.profile) === schoolKey(profile) ? before.community_group_id : null
    // Saving any step reopens onboarding, so an optional step opened from a trip finishes it again.
    return project(await put({ expected: version, profile, step: Math.min(4, step + 1), confirmed, semesterId: before?.semester_id || null, groupId, completed: false,
      ...(confirm && step === 0 && profile.timeZone ? { timeZone: profile.timeZone } : {}) }))
  }

  async function saveProfileSemester(input: { id: string; version: number; calendarVersion: number; submit: boolean; data: unknown; onboardingVersion: number; homeSchool?: string; months?: { start: string; end: string } }) {
    const data = parseSemester(input.data, input.submit)
    const { row: before } = await current()
    const state = project(before)
    if (state.version !== input.onboardingVersion) throw Error('VERSION_CONFLICT')
    const p = state.profile
    const updateBase = input.homeSchool !== undefined && (!state.semesterId || state.semesterId === input.id)
    const startMonth = data.startDate.slice(0, 7) || (input.months?.start ?? (p.startDate ? '' : p.startMonth))
    const endMonth = data.endDate.slice(0, 7) || (input.months?.end ?? (p.endDate ? '' : p.endMonth))
    const previousBase = [p.hostSchool, p.hostCity, p.hostCountryCode, p.timeZone, p.startDate, p.endDate, p.startMonth, p.endMonth]
    const base = [data.schoolName, data.city, data.countryCode, data.timeZone, data.startDate, data.endDate, startMonth, endMonth]
    const baseChanged = updateBase && previousBase.some((field, index) => field !== base[index])
    if (updateBase && startMonth && endMonth && startMonth > endMonth) throw Error('INVALID_DATES')
    const homeSchool = input.homeSchool ?? p.homeSchool
    const linked = !state.semesterId || state.semesterId === input.id
    const next = parseOnboarding({
      ...p, homeSchool, homePlace: p.homeSchool === homeSchool ? p.homePlace : null,
      ...(linked ? { selectedPlaces: p.selectedPlaces.filter(place => data.wishes.some(wish => wish.location?.placeId === place.place.placeId || wish.destination === place.name)) } : {}),
      ...(updateBase ? {
        hostSchool: data.schoolName, hostCity: data.city, hostCountryCode: data.countryCode, timeZone: data.timeZone,
        startDate: data.startDate, endDate: data.endDate, startMonth, endMonth,
        cityPlace: p.hostCity === data.city && p.hostCountryCode === data.countryCode ? p.cityPlace : null,
        hostPlace: p.hostSchool === data.schoolName && p.hostCity === data.city && p.hostCountryCode === data.countryCode ? p.hostPlace : null,
        ...(baseChanged ? { calendarReviewed: data.calendarCoverage === 'reviewed', calendarStatus: data.calendarCoverage === 'reviewed' ? 'available' : 'unknown' } : {}),
      } : {}),
    })
    const semester = await rpc<SemesterRecord>('cems_save_semester', { p_id: input.id, p_version: input.version, p_data: data, p_submit: input.submit, p_calendar_version: input.calendarVersion })
    const groupId = schoolKey(p) === schoolKey(next) ? state.communityGroupId : null
    const saved = await put({ expected: state.version, profile: next, step: before?.step ?? 0, confirmed: before?.confirmed_steps ?? [],
      semesterId: state.semesterId ?? semester.id, groupId, completed: Boolean(before?.completed_at) })
    return { semester, onboarding: project(saved) }
  }

  async function community() {
    const state = await load()
    const key = schoolKey(state.profile)
    if (!key) return null
    return await rpc<{ id: number; name: string; members: number; joined: boolean } | null>('cems_school_group_info', { p_key: key }) ?? null
  }

  async function decideCommunity(action: 'join' | 'create', version: number) {
    const { row } = await current()
    if (!row || row.version !== version) throw Error('VERSION_CONFLICT')
    if (!row.confirmed_steps.includes(0) || !row.profile.homeSchool.trim()) throw Error('请先确认母校')
    const name = (row.profile.homeSchool + (/[㐀-鿿]/.test(row.profile.homeSchool) ? '旅行团' : ' Travel Group')).slice(0, 50)
    let groupId: number
    try { groupId = await rpc<number>('cems_school_group_join', { p_key: schoolKey(row.profile), p_name: name, p_create: action === 'create' }) }
    catch (error) { if (/SCHOOL_GROUP_MISSING/.test(String((error as Error).message))) throw Error('暂未找到这个母校旅行圈'); throw error }
    return project(await put({ expected: version, profile: parseOnboarding(row.profile), step: row.step, confirmed: row.confirmed_steps,
      semesterId: row.semester_id, groupId, completed: Boolean(row.completed_at) }))
  }

  async function finish(version: number) {
    const { row } = await current()
    if (!row || row.version !== version) throw Error('VERSION_CONFLICT')
    if (row.completed_at && row.semester_id) return project(row)
    const p = parseOnboarding(row.profile), id = row.semester_id || randomUUID()
    let old: { version: number; data: SemesterProfile } | undefined
    if (row.semester_id) {
      const context = await rpc<SemesterRecord | null>('cems_semester_context', { p_id: id })
      if (context) old = { version: context.version, data: context.data }
    }
    const data = { ...(old?.data || newSemester(p.timeZone || 'UTC')), title: old?.data.title || [p.hostCity || p.hostSchool, '交换学期'].filter(Boolean).join(' · '),
      schoolName: p.hostSchool, city: p.hostCity, countryCode: p.hostCountryCode, timeZone: p.timeZone || 'UTC', startDate: p.startDate, endDate: p.endDate,
      interests: p.interests, budgetMinor: p.budgetScope === 'semester' ? p.budgetAmountMinor : old?.data.budgetMinor ?? null,
      reserveMinor: p.budgetScope === 'semester' && p.budgetAmountMinor !== null ? p.reserveMinor : old?.data.reserveMinor || 0,
      calendarCoverage: p.calendarReviewed ? 'reviewed' as const : 'unknown' as const, availabilityNote: p.busyNote,
      transport: p.transport === 'unknown' ? 'public' as const : p.transport, pace: p.pace }
    if (p.budgetScope === 'semester') data.currency = p.currency
    const sameCity = old?.data.city === p.hostCity && old?.data.countryCode === p.hostCountryCode
    const school = p.hostPlace || (sameCity && old?.data.schoolName === p.hostSchool ? old.data.locations?.school : undefined)
    const city = p.cityPlace || (sameCity ? old?.data.locations?.city : undefined)
    data.locations = { ...(school ? { school: { ...school, query: [p.hostSchool, p.hostCity, p.hostCountryCode].filter(Boolean).join(', ') } } : {}),
      ...(city ? { city: { ...city, query: [p.hostCity, p.hostCountryCode].filter(Boolean).join(', ') } } : {}) }
    data.wishes = [...(old?.data.wishes || [])]
    for (const place of p.selectedPlaces) if (!data.wishes.some(w => w.location?.placeId === place.place.placeId || w.destination === place.name)) {
      const rank = data.wishes.length + 1
      data.wishes.push({ id: randomUUID(), destination: place.name, experience: place.description, priority: 'want', rank, topRank: rank <= 3 ? rank : null, estimateMinor: null, location: { ...place.place, query: place.name } })
    }
    const calendar = await rpc<number>('cems_semester_calendar_version')
    await rpc('cems_save_semester', { p_id: id, p_version: old?.version || 0, p_data: data, p_submit: false, p_calendar_version: calendar })
    return project(await put({ expected: version, profile: p, step: 4, confirmed: row.confirmed_steps, semesterId: id, groupId: row.community_group_id, completed: true }))
  }

  return { load, save, saveProfileSemester, community, decideCommunity, finish }
}

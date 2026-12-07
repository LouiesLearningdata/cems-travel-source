import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { findExchangeSchool } from '../../../shared/exchangeSchools.js'
import type { ExchangeIdea, ExchangeIdeasResult, ExchangeRoutePreview, IdeaBase, IdeaTier } from '../../../shared/exchangeIdeas.js'
import type { OnboardingProfile } from '../../../shared/onboarding.js'

/**
 * Prepared travel circles for the 33 CEMS schools, so "Places to go" opens at once instead of
 * waiting for live train and flight checks. Built by `npm run presets:exchange` (server folder);
 * the live search still runs for "Search more cities", other dates, a country filter and
 * schools outside the list.
 */
export type PresetLocale = 'en-US' | 'zh-CN'
export interface PresetContent { ideas: ExchangeIdea[]; routePreviews: ExchangeRoutePreview[] }
export interface PresetTier {
  status: ExchangeIdeasResult['status']
  base: IdeaBase | null
  sampleDate: string
  /** Interest tags per city key, to reorder cities by the user's interests. */
  tags: Record<string, string[]>
  locales: Partial<Record<PresetLocale, PresetContent>>
}
export interface ExchangePreset {
  schoolId: string
  city: string
  countryCode: string
  generatedAt: string
  tiers: Partial<Record<IdeaTier, PresetTier>>
}

export const presetFolder = fileURLToPath(new URL('./presets/', import.meta.url))
/** Older presets fall back to the live search, so train times and routes do not go stale. */
export const presetMaxAgeDays = 120
const cache = new Map<string, ExchangePreset | null>()

export function loadPreset(schoolId: string): ExchangePreset | null {
  if (!/^[a-z]+$/.test(schoolId)) return null
  if (!cache.has(schoolId)) {
    try { cache.set(schoolId, JSON.parse(readFileSync(presetFolder + schoolId + '.json', 'utf8')) as ExchangePreset) }
    catch { cache.set(schoolId, null) }
  }
  return cache.get(schoolId) ?? null
}

interface PresetRequest {
  tier: IdeaTier; locale: PresetLocale; interests: string[]
  date?: string; exclude: string[]; excludeCities: string[]; destinationCountry?: string; more: boolean
}
export function presetIdeas(profile: OnboardingProfile, request: PresetRequest, today: string): Omit<ExchangeIdeasResult, 'availability' | 'sampleInCalendar'> | null {
  if (request.more || request.date || request.destinationCountry || request.exclude.length || request.excludeCities.length) return null
  const school = findExchangeSchool(profile.hostSchool)
  if (!school || school.city !== profile.hostCity || school.countryCode !== profile.hostCountryCode) return null
  const preset = loadPreset(school.id)
  const tier = preset?.tiers[request.tier]
  const content = tier?.locales[request.locale]
  // A circle without cities is not served: the live search may still find some.
  if (!preset || !tier || !content || tier.status !== 'ready' || !content.ideas.length) return null
  if (Date.parse(today + 'T12:00:00Z') - Date.parse(preset.generatedAt) > presetMaxAgeDays * 86400000) return null
  const score = (key: string) => (tier.tags[key] ?? []).filter(tag => request.interests.includes(tag)).length
  const ideas = [...content.ideas].sort((a, b) => score(b.cityKey) - score(a.cityKey))
  return { base: tier.base, ideas, routePreviews: content.routePreviews, status: tier.status, sampleDate: tier.sampleDate }
}

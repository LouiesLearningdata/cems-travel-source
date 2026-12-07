/**
 * Builds the prepared travel circles for every CEMS school (see presets.ts).
 *
 *   npm run presets:exchange                 # missing or older than 30 days
 *   npm run presets:exchange -- --force      # rebuild all
 *   npm run presets:exchange -- unisg bocconi
 *
 * Uses the same Google, transit and flight lookups as the live search, once per school and circle;
 * cities are chosen once and then described in English and Chinese.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'
import { exchangeSchools, type ExchangeSchool } from '../../../shared/exchangeSchools.js'
import { ideaTiers, type IdeaTier } from '../../../shared/exchangeIdeas.js'
import { blankOnboarding } from '../../../shared/onboarding.js'
import { localDate } from '../../../shared/travel.js'
import { cityKey } from './catalog.js'
import { lookupExchangeLocation } from './places.js'
import { presetFolder, type ExchangePreset, type PresetLocale, type PresetTier } from './presets.js'

dotenv.config({ path: fileURLToPath(new URL('../../../.env', import.meta.url)) })
const { chooseIdeas, renderIdeas, routeSample } = await import('./index.js')

const args = process.argv.slice(2)
const force = args.includes('--force')
const only = args.filter(arg => !arg.startsWith('--'))
const refreshAfterDays = 30
const locales: PresetLocale[] = ['en-US', 'zh-CN']

async function fresh(school: ExchangeSchool) {
  try {
    const saved = JSON.parse(await readFile(presetFolder + school.id + '.json', 'utf8')) as ExchangePreset
    return Date.now() - Date.parse(saved.generatedAt) < refreshAfterDays * 86400000 && Object.keys(saved.tiers).length === ideaTiers.length
  } catch { return false }
}

type Place = ReturnType<typeof blankOnboarding>['cityPlace']
async function buildTier(school: ExchangeSchool, tier: IdeaTier, cityPlace: Place): Promise<PresetTier> {
  const profile = { ...blankOnboarding(), hostSchool: school.name, hostCity: school.city, hostCountryCode: school.countryCode, timeZone: school.timeZone, cityPlace }
  const today = localDate(new Date(), school.timeZone)
  const sampleDate = routeSample(today, tier, { status: 'review_needed', windows: [] })
  const signal = AbortSignal.timeout(120000)
  const chosen = await chooseIdeas(profile, { tier, interests: [], excludeCities: [], more: false }, sampleDate, signal)
  const tags = Object.fromEntries(chosen.batch.map(({ city }) => [cityKey(city), city.tags ?? []]))
  const result: PresetTier = { status: chosen.status ?? 'no_routes', base: chosen.base, sampleDate, tags, locales: {} }
  if (chosen.status) return result
  for (const locale of locales) result.locales[locale] = await renderIdeas(chosen.batch, locale, [], signal)
  const counts = Object.values(result.locales).map(content => content.ideas.length + content.routePreviews.length)
  result.status = counts.some(Boolean) ? 'ready' : 'no_routes'
  return result
}

async function buildSchool(school: ExchangeSchool) {
  const started = Date.now()
  const preset: ExchangePreset = { schoolId: school.id, city: school.city, countryCode: school.countryCode, generatedAt: new Date().toISOString(), tiers: {} }
  // The same map lookup onboarding uses for the exchange city.
  const found = await lookupExchangeLocation(school.city, school.countryCode, AbortSignal.timeout(15000)).catch(() => null)
  const cityPlace: Place = found ? { ...found.place, name: school.city }
    : { source: 'google_places', placeId: '', name: school.city, query: school.city + ', ' + school.countryCode, latitude: school.latitude, longitude: school.longitude, resolvedAt: new Date().toISOString() }
  for (const tier of ideaTiers) {
    try { preset.tiers[tier] = await buildTier(school, tier, cityPlace) }
    catch (error) { console.warn(`  ${school.id} ${tier}: ${error instanceof Error ? error.message : error}`) }
  }
  if (!Object.values(preset.tiers).some(tier => tier.status === 'ready')) {
    console.warn(`✗ ${school.id}: no circle found, nothing saved (${ideaTiers.map(tier => tier + ' ' + (preset.tiers[tier]?.status ?? 'error')).join(', ')})`)
    return
  }
  await writeFile(presetFolder + school.id + '.json', JSON.stringify(preset) + '\n')
  const summary = ideaTiers.map(tier => `${tier} ${preset.tiers[tier]?.locales['en-US']?.ideas.length ?? 0}`).join(', ')
  console.log(`✓ ${school.id} (${school.city}) ${summary} · ${Math.round((Date.now() - started) / 1000)}s`)
}

await mkdir(presetFolder, { recursive: true })
const queue = exchangeSchools.filter(school => !only.length || only.includes(school.id))
const todo: ExchangeSchool[] = []
for (const school of queue) if (force || only.length || !await fresh(school)) todo.push(school)
console.log(`Building ${todo.length} of ${queue.length} schools…`)
const workers = Array.from({ length: Number(process.env.PRESET_WORKERS) || 2 }, async () => {
  for (let school = todo.shift(); school; school = todo.shift()) await buildSchool(school)
})
await Promise.all(workers)

import type { OnboardingRecommendation } from './onboarding.js'

export const ideaTiers = ['rail', 'short_flight', 'long_flight'] as const
export type IdeaTier = typeof ideaTiers[number]
export const flightMinutesByTier = { short_flight: [1, 180], long_flight: [181, 420] } as const
export type FlightIdeaTier = keyof typeof flightMinutesByTier
export const citiesPerIdeaBatch = 6
export const maxIdeaHistory = 90
export const ideaDays: Record<IdeaTier, number> = { rail: 1, short_flight: 3, long_flight: 5 }
// ISO alpha-2 choices for exchange locations, independent of the route-sharing coverage.
export const exchangeCountries = ('AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW').split(' ')
export interface ExchangeBaseLocation { place: OnboardingRecommendation['place']; timeZone: string }
export function exchangeCountryOptions(locale: string, current: string) {
  const names=new Intl.DisplayNames([locale],{type:'region'})
  const codes=exchangeCountries.includes(current)||!current?exchangeCountries:[...exchangeCountries,current]
  return codes.map(code=>({code,name:names.of(code)||code})).sort((a,b)=>a.name.localeCompare(b.name,locale))
}

export interface IdeaPoint {
  latitude: number
  longitude: number
}
export interface IdeaBase extends IdeaPoint {
  name: string
  timeZone: string
}
export interface IdeaWindow {
  from: string
  to: string
}
export interface IdeaAvailability {
  status: 'review_needed' | 'dates_needed' | 'outside_coverage' | 'reviewed'
  windows: IdeaWindow[]
}
export interface IdeaSource {
  label: string
  url: string
  checkedAt: string
}
export interface IdeaPhoto {
  name: string
  subject: string
  url: string
  authors: { name: string; url: string }[]
}
export interface IdeaSight extends IdeaPoint {
  id: string
  name: string
  description: string
  photo: IdeaPhoto | null
  mapsUrl: string
}
export interface ConnectionLeg {
  minutes: number
  from: string
  to: string
  lines: string[]
  encodedPath: string
}
export interface TransitLeg extends ConnectionLeg {
  departure: string
  arrival: string
}
export type RailIdeaRoute = {
  mode: 'rail'
  source: IdeaSource
  operator?: IdeaSource
} & ({ date: string; outbound: TransitLeg; inbound: TransitLeg; visitMinutes: number }
  | { date: null; outbound: ConnectionLeg; inbound: ConnectionLeg; visitMinutes: null })
export interface IdeaAirport extends IdeaPoint {
  code: string
  city: string
}
export interface FlightIdeaRoute {
  mode: 'flight'
  minutes: number
  origin: IdeaAirport
  destination: IdeaAirport
  access: ConnectionLeg
  accessSource: IdeaSource
  source: IdeaSource
  months?: number[]
}
export type IdeaRoute = RailIdeaRoute | FlightIdeaRoute
export interface ExchangeIdea {
  cityKey: string
  wish: OnboardingRecommendation
  route: IdeaRoute
  photo: IdeaPhoto | null
  sights: IdeaSight[]
}
export interface ExchangeRoutePreview {
  cityKey: string
  name: string
  country: string
  route: IdeaRoute
}
export interface ExchangeIdeasResult {
  base: IdeaBase | null
  availability: IdeaAvailability
  ideas: ExchangeIdea[]
  routePreviews?: ExchangeRoutePreview[]
  status: 'ready' | 'no_base' | 'base_unresolved' | 'no_airport' | 'no_routes' | 'temporarily_unavailable'
  sampleDate: string
  sampleInCalendar: boolean
}

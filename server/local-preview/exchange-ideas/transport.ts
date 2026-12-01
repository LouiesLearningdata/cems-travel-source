import { lookupTransit } from '../../src/tools/transit.js'
import { combineSignals } from '../../src/utils/abort.js'
import { searchYuanbao } from '../../src/tools/yuanbaoSearch.js'
import { zonedInstant } from '../../shared/coordinationPlanning.js'
import { localDate, kmBetween } from '../../shared/travel.js'
import { flightMinutesByTier, type FlightIdeaTier, type IdeaBase, type IdeaPoint, type IdeaSource, type RailIdeaRoute, type TransitLeg } from '../../shared/exchangeIdeas.js'
import { airportByCode, airportIndex, flightMarketName, nearbyAirports, publishedFlights, railOperator, type CityCandidate, type IndexedAirport, type PublishedFlight } from './catalog.js'
import { referenceAirportTransfers } from './rail-references.js'

type Waypoint = { location: { latLng: IdeaPoint } } | { address: string }
const point = (p: IdeaPoint): Waypoint => ({ location: { latLng: { latitude: p.latitude, longitude: p.longitude } } })
const address = (name: string): Waypoint => ({ address: name })
const transitUrl = (from: string, to: string) => 'https://www.google.com/maps/dir/?' + new URLSearchParams({ api: '1', origin: from, destination: to, travelmode: 'transit' })

export async function transitLeg(from: Waypoint, to: Waypoint, departureTime: string, rail: boolean, signal?: AbortSignal): Promise<TransitLeg | null> {
  const [leg] = await lookupTransit(from,to,{mode:rail?'rail':'any',time:departureTime,path:true,signal})
  if(!leg)return null
  const {minutes,departure,arrival,from:origin,to:destination,lines,encodedPath}=leg
  return {minutes,departure,arrival,from:origin,to:destination,lines,encodedPath}
}

export function qualifiesForDayTrip(outbound: TransitLeg, inbound: TransitLeg, date: string, timeZone: string) {
  const moments = [outbound.departure,outbound.arrival,inbound.departure,inbound.arrival].map(value => new Date(value))
  if (moments.some(moment => !Number.isFinite(+moment) || localDate(moment,timeZone) !== date)) return false
  return outbound.minutes > 0 && inbound.minutes > 0 && outbound.minutes <= 240 && inbound.minutes <= 240 &&
    outbound.minutes + inbound.minutes <= 480 && +moments[2] - +moments[1] >= 3*3600000
}
export function dayTripPair(outbounds: TransitLeg[], inbounds: TransitLeg[], date: string, timeZone: string) {
  for (const outbound of outbounds) {
    const inbound = inbounds.find(candidate => qualifiesForDayTrip(outbound,candidate,date,timeZone))
    if (inbound) return {outbound,inbound}
  }
  return null
}
const countries=new Intl.DisplayNames(['en'],{type:'region'})
export async function railRoute(base: IdeaBase, city: CityCandidate, date: string, country: string, signal?: AbortSignal): Promise<RailIdeaRoute | null> {
  const target = city.rail ? address(`${city.rail}, ${countries.of(city.country) || city.country}`) : point(city)
  const options=(from:Waypoint,to:Waypoint,time:string)=>lookupTransit(from,to,{
    mode:'rail',time:zonedInstant(date,time,base.timeZone),alternatives:true,path:true,signal,
  })
  const [outbounds,inbounds] = await Promise.all([
    options(point(base),target,'07:30'),
    options(target,point(base),'17:00'),
  ])
  const pair=dayTripPair(outbounds,inbounds,date,base.timeZone) ??
    (outbounds.length ? dayTripPair(outbounds,await options(target,point(base),'19:00'),date,base.timeZone) : null)
  if (!pair) return null
  const {outbound,inbound}=pair
  return { mode:'rail', date, outbound, inbound,
    visitMinutes: Math.floor((Date.parse(inbound.departure)-Date.parse(outbound.arrival))/60000),
    source:{label:'Google Maps',url:transitUrl(base.name, `${outbound.to}, ${city.name}`),checkedAt:new Date().toISOString()}, operator:railOperator(country) }
}

export async function reachableAirports(base: IdeaBase, date: string, country: string, signal?: AbortSignal) {
  const arrivals = await Promise.all(nearbyAirports(base).map(async airport => {
    const access = await transitLeg(point(base),address(`${airport.code} Airport, ${airport.city}`),
      zonedInstant(date,'09:00',base.timeZone),false,signal)
    if (!access || access.minutes > 180) return null
    return { airport, access, source:{ label:'Google Maps', url:transitUrl(base.name, `${airport.code} Airport`), checkedAt:new Date().toISOString() } }
  }))
  const reachable = arrivals.filter(result => result !== null)
  const liveCodes=new Set(reachable.map(connection=>connection.airport.code))
  const published=referenceAirportTransfers(base,country).filter(connection=>!liveCodes.has(connection.airport.code))
  // Consider the two easiest airports with flight networks, plus the closest local one.
  return [...reachable,...published].sort((a,b) => accessScore(a) - accessScore(b)).slice(0,3)
}
function accessScore(reachable: {access:{minutes:number};airport:IndexedAirport}) {
  return reachable.access.minutes + (reachable.airport.large ? 0 : 35)
}
export function flightBand(minutes: number): FlightIdeaTier | null {
  return (['short_flight','long_flight'] as const).find(tier=>{
    const [min,max]=flightMinutesByTier[tier]
    return minutes>=min && minutes<=max
  }) ?? null
}
const airlineDomains = ['swiss.com','lufthansa.com','austrian.com','brusselsairlines.com','discover-airlines.com','flyedelweiss.com',
  'airfrance.com','airfrance.fr','klm.com','klm.nl','britishairways.com','aegeanair.com','iberia.com','vueling.com','flysas.com',
  'finnair.com','lot.com','easyjet.com','ryanair.com','wizzair.com','flytap.com','turkishairlines.com','emirates.com','etihad.com',
  'qatarairways.com','airindia.com','aircanada.com','united.com','delta.com','aa.com','aerlingus.com','virginatlantic.com','singaporeair.com',
  'cathaypacific.com','jal.co.jp','ana.co.jp','koreanair.com','flyscoot.com','airasia.com','qantas.com','flynorse.com','frenchbee.com',
  'airnewzealand.com','latamairlines.com','aeromexico.com','avianca.com','jetstar.com','evaair.com','china-airlines.com','transavia.com','icelandair.com']

function operatorSite(url: string) {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'https:' && !parsed.port && !parsed.username && !parsed.password &&
      airlineDomains.find(domain => parsed.hostname === domain || parsed.hostname.endsWith('.'+domain))
  } catch { return undefined }
}
/** Co-locate the airport codes and a stated direct duration in a carrier's route details. */
export function confirmedFlightMinutes(text: string, from: string, to: string): number | null {
  if (!/^[A-Z]{3}$/.test(from) || !/^[A-Z]{3}$/.test(to)) return null
  const pair = String.raw`\b${from}\s*[-–—→/]\s*${to}\b`
  const time = String.raw`(?:(\d{1,2}):(\d{2})|(\d{1,2})\s*(?:hours?|hrs?|h)\s*(?:(\d{1,2})\s*(?:minutes?|mins?|m))?)`
  const officialFlightInfo = new RegExp(String.raw`Flight duration\s+(?:approx\.?\s*)?${time}\s*Departure and arrival airport\s*${pair}\s*Non[- ]?stop flight\b`,'i')
  const explicitDuration = new RegExp(String.raw`${pair}[^.!?]{0,100}?(?:flight duration\s*\(direct flight available\)|non[- ]?stop flight duration|direct flight duration)\s*[:–-]?\s*${time}`,'i')
  const match = officialFlightInfo.exec(text) || explicitDuration.exec(text)
  if (!match) return null
  const minutes = Number(match[2] || match[4] || 0)
  return minutes < 60 ? Number(match[1] || match[3])*60 + minutes : null
}
const groupCarriers: Record<string, [string,string,string]> = {
  ZRH:['www.swiss.com','ch','zurich'],GVA:['www.swiss.com','ch','geneva'],VIE:['www.austrian.com','at','vienna'],
  FRA:['www.lufthansa.com','de','frankfurt'],MUC:['www.lufthansa.com','de','munich'],BER:['www.lufthansa.com','de','berlin'],
  BRU:['www.brusselsairlines.com','be','brussels'],
}
function carrierRouteUrl(origin: IndexedAirport, target: IndexedAirport) {
  const carrier = groupCarriers[origin.code]
  if (!carrier) return null
  const slug = flightMarketName(target).normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')
  return slug ? `https://${carrier[0]}/lhg/${carrier[1]}/en/o-d/cy-cy/${carrier[2]}-${slug}` : null
}
async function carrierPage(url: string, signal?: AbortSignal) {
  // URLs here are constructed from the approved carrier and airport registry, never supplied by the model.
  const response = await fetch(url,{redirect:'error',signal:combineSignals(signal,AbortSignal.timeout(7000)),headers:{Accept:'text/html'}})
  if (!response.ok || !response.body) return ''
  const reader = response.body.getReader(), chunks: Uint8Array[] = []
  let bytes = 0
  while (bytes < 850000) {
    const next = await reader.read()
    if (next.done) break
    chunks.push(next.value)
    bytes += next.value.byteLength
  }
  await reader.cancel().catch(() => undefined)
  return Buffer.concat(chunks).toString('utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,' ').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi,' ')
    .replace(/<[^>]+>/g,' ').replace(/&nbsp;|&#160;|&thinsp;|&#xA0;/gi,' ').replace(/\s+/g,' ')
}
function emiratesFlightMinutes(text:string,from:string,to:string) {
  const card=new RegExp(String.raw`Departure on .{0,180}?\(${from}\).{0,150}?Total flight duration\s*(\d{1,2})\s*Hours?\s*(\d{1,2})\s*minutes?.{0,230}?Arrival on .{0,135}?\(${to}\)`,'i').exec(text)
  return card && Number(card[2])<60 ? Number(card[1])*60+Number(card[2]) : null
}
export async function researchFlight(origin: IndexedAirport, target: IndexedAirport, tier: FlightIdeaTier, signal?: AbortSignal): Promise<PublishedFlight | null> {
  const generated = carrierRouteUrl(origin,target)
  const candidate=(minutes:number|null,label:string,url:string) =>
    minutes!==null && flightBand(minutes)===tier ? {from:origin.code,to:target.code,minutes,label,url} : null
  const parse=(page:string,domain:string)=>confirmedFlightMinutes(page,origin.code,target.code) ??
    (domain==='emirates.com'?emiratesFlightMinutes(page,origin.code,target.code):null)
  try {
    const query=`${flightMarketName(origin)} ${origin.code} to ${flightMarketName(target)} ${target.code} nonstop flight duration`
    const preferred=generated?operatorSite(generated):target.code==='DXB'||origin.code==='DXB'?'emirates.com':undefined
    const direct=generated&&preferred?carrierPage(generated,signal).then(page=>candidate(parse(page,preferred),preferred,generated)).catch(()=>null):null
    const network=combineSignals(signal,AbortSignal.timeout(8200))
    const scans=await Promise.allSettled([
      searchYuanbao({query},network),
      ...(preferred?[searchYuanbao({query,site:preferred},network)]:[]),
      direct,
    ])
    signal?.throwIfAborted()
    const found=scans.flatMap(scan=>scan.status==='fulfilled'&&scan.value?[scan.value]:[])
    const published=found.find(result=>'minutes' in result)
    if (published) return published
    const items=found.flatMap(result=>'items' in result?result.items:[])
    const sources = [...new Map(items.map(item=>[item.link,item])).values()].flatMap(item => {
      const domain = operatorSite(item.link)
      return domain && !/\.pdf(?:\?|$)/i.test(item.link) ? [{item,domain}] : []
    })
    for (const {item,domain} of sources) {
      const match=candidate(parse(item.title+' '+item.snippet,domain),domain,item.link)
      if (match) return match
    }
    const verified = await Promise.all(sources.filter(({item})=>item.link!==generated).slice(0,2).map(async ({item,domain}) =>
      carrierPage(item.link,signal).then(page=>candidate(parse(page,domain),domain,item.link)).catch(()=>null)))
    return verified.find(idea=>idea!==null) || null
  } catch { signal?.throwIfAborted() }
  return null
}
export function referenceFlights(airport: IndexedAirport, tier: FlightIdeaTier) {
  return publishedFlights.filter(flight => flight.from===airport.code && flightBand(flight.minutes)===tier && airportByCode.has(flight.to))
}
/** Great-circle distance only orders searches. It is never displayed as a trip or flight duration. */
export function flightTargets(airport: IndexedAirport, tier: FlightIdeaTier, country?:string) {
  const short = ['LHR','MAD','ATH','LIS','BCN','EDI','MAN','LGW','OPO','PMI','NCE','VLC','CPH','OSL','ARN','HEL','DUB','CDG','AMS','VIE','PRG','BUD','FCO','NAP','MLA','IST','RAK','TUN','CMN','KEF','WAW','KRK',
    'KIX','ICN','HKG','TPE','SGN','SIN','KUL','BKK','DPS','SYD','MEL','AKL','SFO','LAX','LAS','YVR','ORD','YYZ','BOS','JFK','MEX','CUN','MIA','LIM','BOG','SCL','GRU']
  const long = ['KEF','TFS','LPA','FNC','CAI','HRG','TBS','EVN','AMM','DXB','AUH','DOH','ACE','FUE','DSS','JED','DEL','BOM',
    'NRT','ICN','HKG','MNL','HAN','SGN','SIN','BKK','DPS','SYD','PER','AKL','HNL','LAX','SFO','JFK','MEX','LIM','BOG','GRU','EZE','CPT','JNB','MRU']
  const [min,max] = tier === 'short_flight' ? [150,2800] : [1250,6500]
  const popular=tier==='short_flight'?short:long
  return airportIndex.filter(target=>country ? target.country===country : target.large || popular.includes(target.code))
    .map(target=>({target,distance:kmBetween(airport,target),popular:popular.indexOf(target.code)}))
    .filter(({distance})=>distance>=min && distance<=max)
    .sort((a,b)=>{
      const rank=(item:typeof a)=>item.popular>=0?item.popular:(popular.length+Math.abs(item.distance-(min+max)/2)/100)
      return rank(a)-rank(b)
    }).slice(0,30).map(item=>item.target)
}

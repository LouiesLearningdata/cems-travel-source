import { config } from '../../src/config.js'
import { combineSignals } from '../../src/utils/abort.js'
import { searchTimeZone } from '../../src/tools/geocoding.js'
import { kmBetween } from '../../shared/travel.js'
import type { ExchangeBaseLocation, ExchangeIdea, IdeaPhoto, IdeaPoint, IdeaRoute, IdeaSight } from '../../shared/exchangeIdeas.js'
import { publicCity } from '../onboardingAgent.js'
import { cityKey, type CityCandidate } from './catalog.js'

type PlacesLanguage = 'en-US' | 'zh-CN'
interface PublishedPlace {
  id: string
  displayName?: { text?: string }
  location?: IdeaPoint
  primaryType?: string
  primaryTypeDisplayName?: { text?: string }
  editorialSummary?: { text?: string }
  photos?: { name?: string; widthPx?: number; heightPx?: number; googleMapsUri?: string; authorAttributions?: { displayName?: string; uri?: string }[] }[]
  googleMapsUri?: string
}
const fields = 'id,displayName,location,primaryType,primaryTypeDisplayName,editorialSummary,photos,googleMapsUri'
const photoName = /^places\/[\w-]+\/photos\/[\w-]+$/
function trustedLink(value?: string) {
  if (!value) return ''
  try {
    const url = new URL(value.startsWith('//')?'https:'+value:value)
    return url.protocol==='https:' && ['maps.google.com','www.google.com','maps.app.goo.gl','google.com'].includes(url.hostname) &&
      !url.port && !url.username && !url.password ? url.href : ''
  } catch { return '' }
}
export function googlePlaceLink(name: string, placeId: string) {
  return 'https://www.google.com/maps/search/?'+new URLSearchParams({api:'1',query:name,query_place_id:placeId})
}
export async function lookupExchangeLocation(city:string,country:string,signal?:AbortSignal):Promise<ExchangeBaseLocation|null> {
  const point=await publicCity(city,signal,undefined,country)
  if (!point) return null
  const place={source:'google_places' as const,placeId:point.placeId,name:city,query:city+', '+country,
    latitude:point.lat,longitude:point.lon,resolvedAt:new Date().toISOString()}
  const timeZone=await searchTimeZone(point.lat,point.lon,signal)??''
  return {place,timeZone}
}
function picture(place: PublishedPlace, label: string): IdeaPhoto | null {
  const photos = place.photos?.filter(photo => photoName.test(photo.name ?? '')) ?? []
  const photo = photos.find(photo => (photo.widthPx ?? 0) >= (photo.heightPx ?? 0)) ?? photos[0]
  if (!photo?.name) return null
  return { name:photo.name, subject:label,
    url:trustedLink(photo.googleMapsUri) || trustedLink(place.googleMapsUri) || googlePlaceLink(label,place.id),
    authors:photo.authorAttributions?.filter(author => author.displayName).map(author => ({name:author.displayName!, url:trustedLink(author.uri)})) ?? [] }
}

export async function googlePlaces(action: 'searchText' | 'searchNearby', body: Record<string, unknown>, signal?: AbortSignal): Promise<PublishedPlace[]> {
  if (!config.places.googleKey) return []
  try {
    const response = await fetch('https://places.googleapis.com/v1/places:'+action, {
      method:'POST',headers:{'Content-Type':'application/json','X-Goog-Api-Key':config.places.googleKey,
        'X-Goog-FieldMask':fields.split(',').map(field=>'places.'+field).join(',')},body:JSON.stringify(body),
      signal:combineSignals(signal,AbortSignal.timeout(8500)),
    })
    if (!response.ok) return []
    return ((await response.json()) as {places?: PublishedPlace[]}).places ?? []
  } catch { signal?.throwIfAborted(); return [] }
}
async function googlePlace(id: string, lang: PlacesLanguage, signal?: AbortSignal): Promise<PublishedPlace | null> {
  if (!config.places.googleKey || !/^[\w-]+$/.test(id)) return null
  try {
    const response = await fetch(`https://places.googleapis.com/v1/places/${id}?languageCode=${lang}`,
      {headers:{'X-Goog-Api-Key':config.places.googleKey,'X-Goog-FieldMask':'id,displayName,location,photos,googleMapsUri'},
        signal:combineSignals(signal,AbortSignal.timeout(6500))})
    return response.ok ? await response.json() as PublishedPlace : null
  } catch { signal?.throwIfAborted(); return null }
}

const attractionNotes: Record<string, [string, string]> = {
  'Chapel Bridge':['走过罗伊斯河上的木桥，看桥上三角画和河畔老城。','Cross the wooden bridge over the Reuss and look up at its painted panels.'],
  'Swiss Museum of Transport':['看火车、飞机和城市交通的展览。下雨时适合把半天留在这里。','Explore trains, planes and city transport. It is an indoor option for a rainy afternoon.'],
  'Chur Cathedral':['沿老城石板路登上主教区，看教堂外观和庭院。','Follow the old town lanes uphill to the cathedral and its courtyard.'],
  'Bündner Kunstmuseum':['在历史别墅与当代扩建馆之间看格劳宾登的地方艺术。','Explore Graubünden art in a historic villa and its contemporary extension.'],
  'Marienplatz':['先从市政厅和广场认识老城，附近几条街适合步行串起来。','Get your bearings around the town hall and old town square before exploring the nearby lanes.'],
  'Deutsches Museum':['亲手体验科学和技术展品，重点挑几层逛会更从容。','Try hands-on science and technology exhibits. Choose a few galleries to explore in depth.'],
  'Museo del Prado':['看西班牙绘画经典，适合挑一个馆藏主题慢慢看。','Explore Spanish painting by following one theme through the collection.'],
  'El Retiro Park':['在绿荫、湖面和花园之间走走，给看展的一天留一点轻松时间。','Take a breather between galleries with the park’s shaded paths, lake and gardens.'],
  'Acropolis of Athens':['登上高地看帕特农神庙和雅典全景，出行前核对预约。','Climb up for the Parthenon and city views. Check entry times before travelling.'],
  'Acropolis Museum':['从出土雕塑和模型了解卫城的来历，也适合避开正午。','See excavated sculpture and models that put the Acropolis ruins in context.'],
  'Belém Tower':['从塔外看特茹河的开阔河面，顺路走贝伦河岸。','Look out over the Tagus from the tower area, then follow the Belém waterfront.'],
  'Miradouro de Santa Luzia':['顺着阿尔法玛坡路上来，在观景台看红瓦房和港口。','Walk up through Alfama for a view over tiled roofs and the harbour.'],
  'Halifax Citadel National Historic Site':['在星形堡垒了解港口防御历史，从城墙俯看市区。','Learn how the harbour was defended and look over downtown from the star-shaped fort.'],
  'Maritime Museum of the Atlantic':['用海船、文物和展览了解哈利法克斯与大西洋的关系。','Explore the city’s Atlantic connections through ships, objects and maritime exhibits.'],
  'Santa Maria Pier':['从栈桥看白沙滩和海面，适合把海岸散步安排在住宿附近。','Take in the white beach and ocean from the pier, then walk along the coast.'],
  'Pedra de Lume Salt Crater':['到火山口看盐田的颜色与地形，先核对岛内往返接驳。','See the colours and terrain of salt pans inside a crater. Check island transfers before setting off.'],
  'Fortress Hohensalzburg':['上城堡看老城和远山，可以根据体力选择步行或缆车。','Climb to the fortress for old-town and mountain views, on foot or by funicular.'],
  'Mirabell Palace':['过河走花园和对称花坛，远处能看到城堡。','Cross the river for formal gardens and a view back towards the fortress.'],
  'Schlossberg Graz':['登城堡山看钟楼和老城红屋顶，想轻松也可找电梯或缆车。','Go up to the clock tower and red-roof views. Check the lift or funicular for an easier climb.'],
  'Kunsthaus Graz':['看看河边这座外形独特的当代艺术馆，展览以当期为准。','Visit the distinctive contemporary art museum by the river and check the current exhibitions.'],
  'Sagrada Família':['看高迪如何用光线、石柱和立面讲故事，先核对预约时段。','See how Gaudí uses light, columns and façades. Check timed entry.'],
  'Park Güell':['走建筑与绿地交织的山坡，看看马赛克与城市海岸线。','Explore mosaic architecture on a hillside with views towards the coast.'],
}
function sight(place: PublishedPlace, lang: PlacesLanguage, query = ''): IdeaSight | null {
  const name=place.displayName?.text, location=place.location
  if (!name || !location || !Number.isFinite(location.latitude) || !Number.isFinite(location.longitude)) return null
  const photo=picture(place,name)
  const note = attractionNotes[query]?.[lang==='zh-CN'?0:1]
  const type=place.primaryTypeDisplayName?.text
  const short = note || place.editorialSummary?.text || (lang==='zh-CN' ? `${type || '当地景点'}，可在地图上查看位置和参观信息。` : `${type || 'Local sight'}. Open the map to see its location and visitor details.`)
  return { id:place.id,name,...location,photo,description:short.slice(0,220),mapsUrl:trustedLink(place.googleMapsUri) || googlePlaceLink(name,place.id) }
}

async function citySights(city: CityCandidate, lang: PlacesLanguage, signal?: AbortSignal) {
  const found = await Promise.all((city.sights || []).map(async query => {
    const places = await googlePlaces('searchText',{textQuery:`${query}, ${city.name}, ${city.country}`,languageCode:lang,pageSize:3},signal)
    const nearby = places.filter(place=>place.location && kmBetween(city,place.location)<40)
    const candidate = nearby.find(place=>picture(place,query)) ?? nearby[0]
    return candidate ? sight(candidate,lang,query) : null
  }))
  const result=[...new Map(found.filter(candidate => candidate!==null).map(item=>[item.id,item])).values()]
  const ids=new Set(result.map(item=>item.id))
  if (result.length>=2) return result
  const nearby = await googlePlaces('searchNearby',{includedTypes:['tourist_attraction'],languageCode:lang,maxResultCount:8,
    locationRestriction:{circle:{center:{latitude:city.latitude,longitude:city.longitude},radius:6500}}},signal)
  for (const place of nearby) {
    if (ids.has(place.id)) continue
    const item=sight(place,lang)
    if (item) { result.push(item); ids.add(item.id) }
    if (result.length>=3) break
  }
  return result
}

export async function buildCityIdea(city: CityCandidate, route: IdeaRoute, lang: PlacesLanguage, signal?: AbortSignal): Promise<ExchangeIdea | null> {
  const location=await publicCity(city.name,signal,undefined,city.country)
  if (!location) return null
  const resolved={latitude:location.lat,longitude:location.lon}
  const bounds=location.bounds
  // Some city searches resolve to a regional municipality with a remote administrative center.
  const inside=Boolean(city.sights && bounds && city.latitude>=bounds.southwest.lat && city.latitude<=bounds.northeast.lat &&
    city.longitude>=bounds.southwest.lng && city.longitude<=bounds.northeast.lng)
  const separate=kmBetween(city,resolved)>45
  if (separate && !inside) return null
  const named=separate ? city : {...city,...resolved}
  const [sights,cityPlace]=await Promise.all([citySights(named,lang,signal),googlePlace(location.placeId,lang,signal)])
  const zh=lang==='zh-CN', name=zh&&city.zh ? city.zh : location.name
  const authorPhoto=cityPlace ? picture(cityPlace,name) : null
  const photo=authorPhoto || sights.find(item=>item.photo)?.photo || null
  const description=city.character?.[zh?0:1] || (sights.length
    ? zh
      ? `${sights.map(item=>item.name).join('、')}可以串成一次城市探索。`
      : `Explore ${sights.map(item=>item.name).join(' and ')}.`
    : zh ? '可先查看交通和城市地图。' : 'Start with the transport details and city map.')
  const reason=route.mode==='rail'
    ? route.date
      ? (zh?'已查到参考日的火车去程和回程。':'Train journeys in both directions were found for the sample date.')
      : (zh?'参考铁路运营方公布的线路和用时。':'The rail connection uses a published journey time.')
    : (zh?`可从 ${route.origin.code} 查直飞路线，建议留出机场接驳和安检时间。`:`Look up nonstop flights from ${route.origin.code} and leave time for airport transfers and security.`)
  return { cityKey:cityKey(city),photo,sights,route,wish:{ id:'google:'+location.placeId,name,country:city.country,description,reason,
    sourceUrl:googlePlaceLink(name,location.placeId), place:{source:'google_places',placeId:location.placeId,name:location.name,
      query:`${location.name}, ${city.country}`,latitude:named.latitude,longitude:named.longitude,resolvedAt:new Date().toISOString()} } }
}

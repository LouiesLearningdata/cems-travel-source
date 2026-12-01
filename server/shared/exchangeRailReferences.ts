import { kmBetween } from './travel.js'
import type { ConnectionLeg, IdeaBase, IdeaPoint, IdeaSource, RailIdeaRoute } from './exchangeIdeas.js'
import { airportByCode, checkedOn, cityCandidate } from './exchangeCatalog.js'

// Operator-published connections for areas without dated coverage in the transit API.
interface RailStation extends IdeaPoint { name: string; city: string; country: string }
const tokyo:RailStation={name:'Tokyo Station',city:'Tokyo',country:'JP',latitude:35.6812,longitude:139.7671}
const odawara:RailStation={name:'Odawara Station',city:'Odawara',country:'JP',latitude:35.2564,longitude:139.1552}
const atami:RailStation={name:'Atami Station',city:'Atami',country:'JP',latitude:35.104,longitude:139.077}
const kyoto:RailStation={name:'Kyoto Station',city:'Kyoto',country:'JP',latitude:34.9858,longitude:135.7588}
const jrCentral:IdeaSource={label:'JR Central',url:'https://global.jr-central.co.jp/en/info/timetable/',checkedAt:checkedOn}
const stGallen:RailStation={name:'St. Gallen',city:'St. Gallen',country:'CH',latitude:47.423,longitude:9.370}
const lucerne:RailStation={name:'Luzern',city:'Lucerne',country:'CH',latitude:47.050,longitude:8.310}
const zurich:RailStation={name:'Zürich HB',city:'Zurich',country:'CH',latitude:47.378,longitude:8.540}
const vienna:RailStation={name:'Wien Mitte',city:'Vienna',country:'AT',latitude:48.206,longitude:16.385}
const latestCheck='2026-11-22T00:00:00Z'
const rail: { stations:[RailStation,RailStation]; minutes:number; line:string; source:IdeaSource }[] = [
  {stations:[tokyo,odawara],minutes:35,line:'Tokaido Shinkansen · Kodama',source:jrCentral},
  {stations:[tokyo,atami],minutes:45,line:'Tokaido Shinkansen · Kodama',source:jrCentral},
  {stations:[tokyo,kyoto],minutes:130,line:'Tokaido Shinkansen · Nozomi',source:jrCentral},
  {stations:[stGallen,lucerne],minutes:135,line:'Voralpen-Express',source:{label:'SOB',url:'https://unterwegs.sob.ch/en/stories/voralpen-express',checkedAt:latestCheck}},
]
const airportTransfers: { station:RailStation; code:string; minutes:number; line:string; label:string; url:string; checkedAt?:string }[] = [
  {station:tokyo,code:'HND',minutes:30,line:'Keikyu / Tokyo Monorail',label:'Haneda Airport',url:'https://www.tokyo-haneda.com/en/access/train/index.html'},
  {station:tokyo,code:'NRT',minutes:60,line:'Narita Express',label:'JR East',url:'https://www.jreast.co.jp/en/multi/nex/'},
  {station:stGallen,code:'ZRH',minutes:55,line:'IC1 / IC5',label:'SBB',url:'https://network.sbb.ch/en/station/SG/target/ZFH',checkedAt:latestCheck},
  {station:zurich,code:'ZRH',minutes:15,line:'SBB',label:'Zurich Airport',url:'https://www.flughafen-zuerich.ch/en/passengers/practical/parking-and-transport/train-tram-and-bus',checkedAt:latestCheck},
  {station:vienna,code:'VIE',minutes:21,line:'CAT Airport Bus',label:'City Airport Train',url:'https://www.cityairporttrain.com/en/info-service/timetable',checkedAt:latestCheck},
]
function leg(from:string,to:string,minutes:number,line:string):ConnectionLeg {
  return { from,to,minutes,lines:[line],encodedPath:'' }
}
function nearby(base:IdeaBase,station:RailStation) {
  return kmBetween(base,station)<=15
}
export function referenceRailRoutes(base: IdeaBase, country: string) {
  return rail.flatMap(({stations,minutes,line,source})=>{
    const from=stations.find(station=>station.country===country && nearby(base,station))
    const to=stations.find(station=>station!==from)
    const city=to ? cityCandidate(to.city,to.country) : undefined
    if (!from || !to || !city || minutes>240) return []
    const route:RailIdeaRoute={mode:'rail',date:null,visitMinutes:null,source,
      outbound:leg(from.name,to.name,minutes,line), inbound:leg(to.name,from.name,minutes,line)}
    return [{city,route}]
  })
}
export function referenceAirportTransfers(base: IdeaBase, country: string) {
  return airportTransfers.flatMap(row=>{
    const airport=airportByCode.get(row.code)
    if (!airport || row.station.country!==country || !nearby(base,row.station)) return []
    return {airport,access:leg(row.station.name,row.code+' Airport',row.minutes,row.line),
      source:{label:row.label,url:row.url,checkedAt:row.checkedAt ?? checkedOn}}
  })
}

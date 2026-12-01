import {parseDayTourArgs,type DayTourArgs,type DayTourResearch} from './dayTours.js'
import type {TravelSearchItem} from './travelSearch.js'
import type {TicketAppBrief} from './ticketApps.js'
import type {SeasonalBrief} from './seasonalAdvice.js'
import type {PunctualityBrief} from './punctuality.js'
export interface TripResearchArgs extends DayTourArgs {places?:string[];months?:number[]}
export interface TripResearchSource extends TravelSearchItem {id:string;topic:'sights'|'transport'|'tickets'|'stays'|'season'|'apps';fetchedAt:string;operator:boolean}
export interface TripResearch {
 kind:'trip_research';status:'ready'|'partial'|'unavailable';query:TripResearchArgs;fetchedAt:string;sources:TripResearchSource[];
 sights:{name:string;description:string;sourceIds:string[]}[];
 facts:{topic:'transport'|'tickets'|'season';quote:string;sourceId:string}[];
 stayAreas:{name:string;reason:string;sourceIds:string[]}[];
 /** Local public-transport apps to install before arriving; every line cites a source. Absent on older saved research. */
 transitApps?:{name:string;use:string;why:string;sourceIds:string[]}[];
 /** Verified France/Germany ticket apps from the static catalog: where to buy, savings, signup needs. Absent on older saved research. */
 ticketApps?:TicketAppBrief[];
 /** Sourced region × month advice (best time / caution / avoid). Absent on older saved research. */
 seasonal?:SeasonalBrief[];
 /** Operator/region punctuality with planning buffers, plus the train-over-bus rule. Absent on older saved research. */
 punctuality?:{rule:string;entries:PunctualityBrief[]};
 primary:{mode:'independent'|'guided'|'undecided';date:string|null;reason:string;tourId?:string};
 dayTours:DayTourResearch|null;missing:string[];
}
export function parseTripResearchArgs(value:unknown):TripResearchArgs {
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('请提供公开城市与景点')
 const data=value as Record<string,unknown>
 if(Object.keys(data).some(k=>!['destination','departure','startDate','endDate','places','months'].includes(k)))throw Error('研究仅接受公开城市、景点、月份与日期')
 const {places,months,...base}=data,args=parseDayTourArgs(base)
 if(places!==undefined&&(!Array.isArray(places)||places.length>12||places.some(place=>{try{parseDayTourArgs({destination:place,departure:args.departure});return false}catch{return true}})))throw Error('一次研究最多12个公开景点')
 if(months!==undefined&&(!Array.isArray(months)||months.length>12||months.some(month=>!Number.isInteger(month)||month<1||month>12)))throw Error('月份无效')
 return{...args,...(places===undefined?{}:{places:[...new Set(places as string[])]}),...(months===undefined?{}:{months:[...new Set(months as number[])]})}
}

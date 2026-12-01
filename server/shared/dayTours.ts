import type {TravelSearchItem} from './travelSearch.js';
export interface IndependentSource extends TravelSearchItem {fetchedAt:string;topic:'transport'|'tickets';operator?:boolean}
export interface AccessAssessment {access:'easy'|'difficult'|'unknown';evidenceUrls:string[];reason:string}
import { datesBetween } from './travel.js';
export interface DayTourArgs { destination:string; departure:string; startDate?:string; endDate?:string }
export interface DayTourCandidate { id:string; platform:'GetYourGuide'|'Klook'; title:string; url:string; snippet:string; durationMinutes:number|null; durationEvidence:string; reviewed:boolean; transportEvidence:string; fetchedAt:string; publishedAt:string|null }
export interface DayTourResearch { kind:'day_tours'; status:'ready'|'partial'|'unavailable'; candidates:DayTourCandidate[]; searches:{platform:string;status:'completed'|'unavailable';count:number}[]; independent?:{sources:IndependentSource[];searchStatus:'completed'|'partial'|'unavailable';access:AccessAssessment;preferredMode:'independent'|'guided'|'undecided'}; analysis:{status:'completed'|'unavailable';summary:string}; weather:{place:string;source:'forecast'|'climate'|'unavailable';days:{date:string;tempMax:number|null;tempMin:number|null;precipitation:number|null;weatherCode:number|null}[];note:string;fetchedAt:string}; note:string;fetchedAt:string }
export function parseDayTourArgs(value:unknown):DayTourArgs {
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('请提供出发城市和游玩目的地');
 const d=value as Record<string,unknown>;if(Object.keys(d).some(k=>!['destination','departure','startDate','endDate'].includes(k)))throw Error('一日游仅接受公开目的地、出发城市和日期');
 const place=(v:unknown)=>{if(typeof v!=='string'||!v.trim()||v.length>100||/[\r\n@]|https?:|bearer\s|\b\d{5,}\b/i.test(v))throw Error('请填写公开城市或景点名称');return v.trim()};
 const result:DayTourArgs={destination:place(d.destination),departure:place(d.departure)};
 if(d.startDate!==undefined||d.endDate!==undefined){if(typeof d.startDate!=='string'||typeof d.endDate!=='string')throw Error('请同时提供起止日期');if(datesBetween(d.startDate,d.endDate).length>14)throw Error('一次比较最多14天，请缩小日期范围');result.startDate=d.startDate;result.endDate=d.endDate;}
 return result;
}
export function tourPlatform(value:string):DayTourCandidate['platform']|null {
 try{const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password)return null;if(/(^|\.)getyourguide\.com$/.test(u.hostname)&&/-t\d+(?:\/|$)/.test(u.pathname))return'GetYourGuide';if(/(^|\.)klook\.com$/.test(u.hostname)&&/\/activity\/\d+/.test(u.pathname))return'Klook';}catch{return null}return null;
}
/** Extract only labelled duration fields, never a transfer or stop duration from prose. */
export function tourDuration(snippet:string):{minutes:number|null;evidence:string} {
 const m=snippet.match(/(?:duration|时长|全程|行程时长|活動時間|活动时长)\s*[:：]?\s*(\d{1,2}(?:\.\d+)?)\s*(hours?|hrs?|h\b|小时|小時|minutes?|mins?|分钟|分鐘)(?:\s*(?:and|,)?\s*(\d{1,2})\s*(?:minutes?|mins?|分钟|分鐘))?/i);
 if(!m)return{minutes:null,evidence:''};if(/^\s*(?:-|–|—|to|至|到|~|～)\s*\d/.test(snippet.slice(m.index!+m[0].length)))return{minutes:null,evidence:''};const n=Number(m[1])*(/^(?:hours?|hrs?|h\b|小时|小時)$/i.test(m[2]!)?60:1)+Number(m[3]||0);
 return Number.isInteger(n)&&n>0&&n<=1080?{minutes:n,evidence:m[0]}:{minutes:null,evidence:''};
}

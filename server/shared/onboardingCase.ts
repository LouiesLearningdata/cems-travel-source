/** Anonymous teaching case: public stops from the existing Swiss case; all people and calendars are simulated. */
import type {PlanItem} from './travel.js'
export const caseDays=['2027-10-04','2027-10-05','2027-10-06','2027-10-07','2027-10-08','2027-10-09','2027-10-10','2027-10-11']
export const caseTravelDays=caseDays.slice(3)
export const caseActors=[
 {id:'a',label:'同学 A',en:'Traveler A',city:'St. Gallen',timeZone:'Europe/Zurich',budget:450,busy:[{date:'2027-10-04',start:'09:00',end:'16:00'},{date:'2027-10-06',start:'09:00',end:'16:00'}]},
 {id:'b',label:'同学 B',en:'Traveler B',city:'Vienna',timeZone:'Europe/Vienna',budget:380,busy:[{date:'2027-10-04',start:'09:00',end:'16:00'},{date:'2027-10-05',start:'09:00',end:'16:00'}]},
 {id:'c',label:'同学 C',en:'Traveler C',city:'Barcelona',timeZone:'Europe/Madrid',budget:500,busy:[{date:'2027-10-05',start:'09:00',end:'16:00'},{date:'2027-10-06',start:'14:00',end:'18:00'}]},
] as const
export type CaseRole=typeof caseActors[number]['id']
export const historicalRoute=[
 {day:1,area:'Zürich · Rigi · Lake Lucerne',places:['Zürich','Mount Rigi','Lake Lucerne','Lungern']},
 {day:2,area:'Lauterbrunnen · Mürren',places:['Lauterbrunnen','Mürren','Grindelwald']},
 {day:3,area:'Zermatt · Sunnegga',places:['Zermatt','Sunnegga']},
 {day:4,area:'Lake Brienz · Zermatt',places:['Lake Brienz','Zermatt']},
 {day:5,area:'Zermatt · First · Zürich',places:['Zermatt','First','Zürich']},
]
export interface GroupCaseState{schema:1;role:CaseRole;calendarConfirmed:Record<CaseRole,boolean>;proposed:boolean;version:number;plan:PlanItem[];planConfirmed:Partial<Record<CaseRole,number>>;traveling:boolean;changes:number}
export function blankGroupCase():GroupCaseState{return{schema:1,role:'a',calendarConfirmed:{a:true,b:true,c:false},proposed:false,version:1,plan:[],planConfirmed:{},traveling:false,changes:0}}
export function commonCaseDays(state:GroupCaseState):string[]{return caseActors.every(a=>state.calendarConfirmed[a.id])?caseDays.filter(day=>caseActors.every(actor=>!actor.busy.some(b=>b.date===day))):[]}
export function caseReady(state:GroupCaseState){return state.plan.length>0&&caseActors.every(a=>state.planConfirmed[a.id]===state.version)}
export function safeCaseBrief(state:GroupCaseState){return{schemaVersion:1,kind:'anonymous_teaching_case',group:'三位交换生的瑞士旅行',dataBasis:'Public route stops from the existing Swiss case; simulated participants, calendars and dates. Not a live booking or weather report.',travelers:caseActors.map(a=>({name:a.label,departureCity:a.city,timeZone:a.timeZone})),sharedAvailability:commonCaseDays(state),budget:{currency:'CHF',scope:'per_person_trip',ceiling:Math.min(...caseActors.map(a=>a.budget)),basis:'simulated_user_budget_not_a_quote'},transport:'public',plan:state.plan.map(p=>({place:p.name,date:p.date,start:p.start,durationMinutes:p.durationMinutes,source:p.source})),constraints:['Protect each participant’s confirmed availability and return journey.','Prices, opening, weather and actual connections require checking.','Return proposals for review; do not claim that anything was booked or saved.']}}
export function briefForAi(data:unknown):string{return '请根据下面已确认或明确标记为模拟的旅行资料，提出可供我确认的方案。先补问必要的缺项，保留锁定安排；核对景点、公共交通/必要的一日团和住宿区域。餐饮仅给区域及特色提示，不安排具体餐厅。费用、频率和天气没有来源时保持未知，不声称已预订或修改网页。\n\n'+JSON.stringify(data,null,2)}

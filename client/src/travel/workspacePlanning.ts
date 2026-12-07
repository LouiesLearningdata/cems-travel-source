import { t } from '@/i18n'
import { clone, datesBetween, destinationInfo, validateItinerary, validateTrip, type Place, type TripData } from '../../../server/shared/travel'
import type { JourneyFields, JourneyTurn } from '../../../server/shared/journey'
import type { TransportTicket } from '../../../server/shared/transportTickets'
import type { CompanionMessage } from './service'

export interface PlanningRequest {
  message: string
  history: Pick<CompanionMessage, 'role' | 'content'>[]
  signal: AbortSignal
  progress: (message: string) => void
}

export interface PlanningReply {
  text: string
  tickets?: TransportTicket[]
  destination?: PlanningDestination
  receipt?: { title:string; lines:string[] }
  choices?: { label:string; message:string }[]
}

export type PlanningDestination =
  | { section:'places'; placeId?:string }
  | { section:'plan'; day?:string; draft?:boolean; stopId?:string }
  | { section:'stays'|'expenses' }
  | { section:'overview'; settings?:boolean }

export const confirmItinerary = /^(?:确认(?:并)?保存(?:这版)?(?:为)?正式行程|确认保存这版行程|确认这版(?:正式)?行程|保存这版行程|confirm(?: and save)? (?:this |the )?(?:official )?itinerary|save this itinerary|(?:looks good,?\s*)?(?:save|confirm) (?:it|this (?:version|plan)))[。！!.\s]*$/i
export const buildItinerary = /^(?:(?:请|帮我)?(?:生成(?:日程|行程)草案|补齐(?:日程|行程)|排(?:一下|一排)?(?:每天的)?行程)|(?:please\s+)?(?:generate|build|make) (?:the |my |an? )?(?:itinerary|schedule)(?: draft)?|(?:please\s+)?plan (?:my|the|our) (?:days|trip|itinerary))[。！!.\s]*$/i
export const compareTransport = /^(?:比较火车(?:和|与)飞机|compare trains and flights)[。！!.\s]*$/i
export const planningMessage = /规划|安排|编排|补齐|草案|改到|移到|改成|移除|取消|必去|想去|跳过|不去了|出发地|出发城市|从.{1,35}出发|预算|人数|两个人|\d+\s*人|住[在哪]|住区|住宿|费用|偏好|推荐.{0,10}景点|每日行程|(?:打开|查看|切到|带我去|回到).{1,80}|^.{1,25}(?:出发|号|日)$|\b(?:itinerary|schedule|must.?sees?|mark|skip|move|remove|stay near|stay area|budget|expenses|depart(?:ing)? from|travellers?|recommend places|open|show|go to|fill (?:in|out|up)|draft|day[- ]by[- ]day|(?:each|every|all(?: the)?(?: \w+)?) days?|plan (?:the|my|our|each|every|all)|add .{1,60} to|put .{1,60} on|(?:on|for) (?:mon|tues|wednes|thurs|fri|satur|sun)day)\b/i

function placeKey(name: string) {
  return name.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
}

export function matchPlace<T>(name: string, items: T[], names: (item: T) => string[]): T | undefined {
  const key = placeKey(name)
  if (!key) return
  const exact = items.filter(item => names(item).some(label => placeKey(label) === key))
  if (exact.length) return exact.length === 1 ? exact[0] : undefined
  const partial = items.filter(item => names(item).some(label => placeKey(label).includes(key)))
  return partial.length === 1 ? partial[0] : undefined
}

export function requestedPlanningPage(message:string,places:Place[]):PlanningDestination|undefined {
  const target=/^(?:请\s*)?(?:打开|查看|切到|带我去|回到|open|show|go to)\s*(.+?)[。？！.!?]*$/i.exec(message)?.[1].trim()
  if(!target)return
  if(/^(?:景点(?:清单)?|places)$/i.test(target))return {section:'places'}
  if(/^(?:住宿(?:记录|建议)?|住区(?:建议)?|推荐住区|stay|stay area)$/i.test(target))return {section:'stays'}
  if(/^(?:费用|旅行账本|expenses)$/i.test(target))return {section:'expenses'}
  if(/^(?:旅行设置|行程设置|trip settings)$/i.test(target))return {section:'overview',settings:true}
  if(/^(?:日程草案|行程草案|itinerary draft)$/i.test(target))return {section:'plan',draft:true}
  if(/^(?:每日行程|行程|正式行程|daily itinerary|itinerary)$/i.test(target))return {section:'plan'}
  const place=matchPlace(target,places,item=>[item.name,item.localName])
  if(place)return {section:'places',placeId:place.id}
}

export function directPlanningEdit(message:string,places:Place[]):JourneyTurn|undefined {
  const area=/^(?:请\s*)?(?:把住区设为|住区设为|住区设成|住宿区域设为|住区选)\s*(.{1,120}?)[。！!]*$/.exec(message)?.[1].trim()
  if(area&&!/[？?\r\n]/.test(area))return {reply:'',fields:{stayArea:area},choices:[],action:'continue'}
  // One or several known places: "Mark A and B as must-sees", "Skip C", "把A和B标为必去".
  const many=(target:string,choice:'must'|'want'|'skip'):JourneyTurn|undefined=>{
    const whole=matchPlace(target.replace(/^the\s+/i,'').trim(),places,item=>[item.name,item.localName])
    if(whole)return {reply:'',fields:{},choices:[{name:whole.name,choice}],action:'continue'}
    const names=target.split(/\s*(?:,|，|、|\band\b|&|和|及)\s*/i).map(name=>name.replace(/^the\s+/i,'').trim()).filter(Boolean)
    if(!names.length||names.length>8)return
    const found=names.map(name=>matchPlace(name,places,item=>[item.name,item.localName]))
    if(found.some(place=>!place))return
    return {reply:'',fields:{},choices:found.map(place=>({name:place!.name,choice})),action:'continue'}
  }
  const english=/^(?:please\s+)?(?:mark|set|add|make)\s+(.{1,300}?)\s+(?:as\s+)?(?:an?\s+)?(must[- ]?sees?|interested|want(?:ed)? to go|skip(?:ped)?)[.!]*$/i.exec(message)
  if(english){
    const kind=english[2].toLowerCase()
    const result=many(english[1],kind.startsWith('must')?'must':kind.startsWith('skip')?'skip':'want')
    if(result)return result
  }
  const skip=/^(?:please\s+)?skip\s+(.{1,300}?)[.!]*$/i.exec(message)
  if(skip){const result=many(skip[1],'skip');if(result)return result}
  const match=/^(?:请\s*)?(?:把|将)?\s*(.{1,300}?)\s*(?:标为|设为|设成|列为)?\s*(必去|想去|跳过)[。！!]*$/.exec(message)
  if(match)return many(match[1],match[2]==='必去'?'must':match[2]==='想去'?'want':'skip')
}

export function journeyContext(trip: TripData): JourneyFields {
  return {
    city:trip.customDestination?.city ?? destinationInfo[trip.destination].local,
    country:trip.customDestination?.country ?? {vienna:'AT',barcelona:'ES',swiss:'CH',custom:undefined}[trip.destination],
    departure:trip.departure.trim().slice(0, 120) || undefined,
    startDate:trip.startDate, endDate:trip.endDate, travelerCount:trip.memberCountConfirmed ? trip.travelerCount : undefined,
    pace:trip.pace, budget:trip.budget, currency:trip.currency, interests:trip.interests.map(value => value.trim().slice(0, 70)).filter(Boolean).slice(0, 12),
    needs:trip.needs.trim().slice(0, 1000) || undefined,
    returnTo:trip.scheduleDetails?.returnTo, stayArea:trip.scheduleDetails?.stayArea, transportMode:trip.scheduleDetails?.transportMode,
    localTransport:trip.scheduleDetails?.localTransport, budgetStyle:trip.scheduleDetails?.budgetStyle,
  }
}

export async function reviseJourney(
  trip: TripData, turn: JourneyTurn, places: Place[], lookup: (name: string) => Promise<Place[]>,
) {
  const next = clone(trip), labels: string[] = [], unresolved: string[] = []
  const current = journeyContext(trip)
  const {city, country, departure, returnTo, startDate, endDate, travelerCount, pace, budget, currency, interests, needs, localTransport, budgetStyle, transportMode, stayArea} = turn.fields
  const cityNames = [current.city ?? '', destinationInfo[trip.destination].name]
  if ((city && !cityNames.some(name => placeKey(name) === placeKey(city))) || (country && country !== current.country)) {
    throw new Error(t('这趟旅行的目的地是 '+cityNames[0]+'。可以从「我的旅行」创建另一个目的地的行程。','This trip is for '+cityNames[0]+'. Start another trip under My trips for a different destination.'))
  }
  if (departure !== undefined) next.departure = departure
  if (startDate !== undefined) next.startDate = startDate
  if (endDate !== undefined) next.endDate = endDate
  if (travelerCount !== undefined) { next.travelerCount = travelerCount; next.memberCountConfirmed = true }
  if (pace !== undefined) next.pace = pace
  if (budget !== undefined) next.budget = budget
  if (currency !== undefined) next.currency = currency
  if (interests !== undefined) next.interests = interests
  if (needs !== undefined) next.needs = needs
  const details = {returnTo, stayArea, transportMode, localTransport, budgetStyle}
  for (const [key, value] of Object.entries(details)) {
    if (value !== undefined) next.scheduleDetails = {...next.scheduleDetails, [key]:value}
  }
  if (departure && departure !== trip.departure) labels.push(t('出发地','Departure')+' '+departure)
  if (next.startDate !== trip.startDate || next.endDate !== trip.endDate) labels.push(next.startDate+' – '+next.endDate)
  if (travelerCount !== undefined && (travelerCount !== trip.travelerCount || !trip.memberCountConfirmed)) labels.push(travelerCount+' '+t('人','travellers'))
  if (budget !== undefined && budget !== trip.budget || currency && currency !== trip.currency) labels.push(t('旅行预算','Trip budget'))
  if (stayArea && stayArea !== trip.scheduleDetails?.stayArea) labels.push(t('住区','Stay area')+' '+stayArea)
  if (interests || needs || pace || localTransport || budgetStyle || transportMode || returnTo) labels.push(t('旅行偏好','Trip preferences'))

  const dates = datesBetween(next.startDate, next.endDate)
  let stops = clone(trip.candidate ?? trip.itinerary), adjusted = false
  let focusedPlaceId:string|undefined, affectedDay:string|undefined, affectedStop:string|undefined
  const pinned = {...next.scheduleDetails?.placeDays}
  let pinsChanged = false
  const additions = new Set<string>()
  const searchResults: Place[] = []
  for (const choice of turn.choices) {
    const place = matchPlace(choice.name, places, item => [item.name,item.localName])
    let stop = matchPlace(choice.name, stops, item => [item.name, ...places.filter(place => place.id === item.placeId).map(place => place.localName)])
    if (!stop && place) {
      const same = stops.filter(item => item.placeId === place.id)
      if (same.length === 1) stop = same[0]
      if (same.length > 1 && (choice.date || choice.start || choice.choice === 'remove')) {
        unresolved.push(choice.name)
        continue
      }
    }
    if (!stop && !place) {
      const results = await lookup(choice.name)
      for (const result of results) if (!searchResults.some(item=>item.id===result.id)) searchResults.push(result)
    }
    const known = place ?? matchPlace(choice.name, searchResults, item => [item.name,item.localName])
    if (!stop && !known) { unresolved.push(choice.name); continue }
    if (choice.date && !dates.includes(choice.date)) throw new Error(t('调整日期要在本次旅行期间。','Choose a date within this trip.'))
    if (stop && (choice.date || choice.start || choice.choice === 'remove') && stop.locked) {
      throw new Error(stop.name+' · '+t('请先在每日行程中解锁这一项。','Unlock this stop in the itinerary first.'))
    }
    const id = stop?.placeId ?? known?.id
    if(id)focusedPlaceId=id
    const raw = stop?.name ?? known!.name
    // Catalog names are authored in Chinese; show the English name on the receipt, never rewrite a user's own name.
    const label = known && raw === known.name ? t(raw) : raw
    if (id && choice.choice !== 'keep') {
      if (choice.choice === 'remove') next.selected[id] = 'skip'
      else next.selected[id] = choice.choice
    }
    if (stop && choice.choice === 'remove') {
      stops = stops.filter(item => item.id !== stop!.id)
      affectedDay=stop.date;affectedStop=undefined
      adjusted = true
    } else if (stop && (choice.date || choice.start)) {
      stops = stops.map(item => item.id === stop!.id ? {...item,date:choice.date ?? item.date,start:choice.start ?? item.start,
        transport:{...item.transport,mode:'接驳待核实',minutes:null,basis:'调整时间后请核对接驳。'}} : item)
      adjusted = true
      affectedDay=choice.date??stop.date;affectedStop=stop.id
      if (id && choice.date && pinned[id]) { pinned[id] = choice.date; pinsChanged = true }
    } else if (known && choice.start && choice.choice !== 'skip' && choice.choice !== 'remove') {
      if (!choice.date) throw new Error(t('想把 '+known.name+' 加到哪一天？','What date should I add '+known.name+' to?'))
      if (!next.selected[known.id]) next.selected[known.id]='want'
      affectedDay=choice.date;affectedStop=crypto.randomUUID()
      stops.push({id:affectedStop,placeId:known.id,name:known.name,date:choice.date,start:choice.start,
        latitude:known.latitude,longitude:known.longitude,durationMinutes:known.durationMinutes,locked:false,note:'',reason:known.durationBasis,source:known.source,
        transport:{mode:'接驳待核实',minutes:null,basis:'请核对新增景点的接驳。',checkedAt:new Date().toISOString()}})
      adjusted = true
    } else if (id && choice.date && choice.choice !== 'skip' && choice.choice !== 'remove') {
      if (!next.selected[id]) next.selected[id] = 'want'
      pinned[id] = choice.date
      pinsChanged = true
      additions.add(id)
    }
    if (id && ['skip','remove'].includes(choice.choice) && Object.hasOwn(pinned,id)) { delete pinned[id]; pinsChanged = true }
    const choiceLabels = {must:t('必去','Must-see'),want:t('想去','Interested'),skip:t('跳过','Skip'),remove:t('移除','Removed'),keep:t('保留','Keep')}
    labels.push(label+' · '+([choice.date,choice.start].filter(Boolean).join(' ') || choiceLabels[choice.choice]))
  }
  if (pinsChanged) next.scheduleDetails = {...next.scheduleDetails,placeDays:pinned}
  if (adjusted) {
    next.candidate = stops.sort((a,b)=>(a.date+a.start).localeCompare(b.date+b.start))
    next.candidateReason = t('本次对话提出的行程调整。','Itinerary edits from this conversation.')
  }
  validateTrip(next)
  validateItinerary(next,next.itinerary,[])
  if (next.candidate) {
    try { validateItinerary(next,next.candidate) }
    catch (error) {
      if (adjusted && error instanceof Error && error.message.includes('重叠')) {
        throw new Error(error.message+'。'+t('请告诉我新的开始时间。','Tell me a different start time.'))
      }
      throw error
    }
  }
  return {data:next,labels,unresolved,adjusted,additions:[...additions],searchResults,focusedPlaceId,affectedDay,affectedStop}
}

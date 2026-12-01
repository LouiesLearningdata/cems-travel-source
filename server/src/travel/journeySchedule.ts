import {zonedInstant,type RouteObservation} from '../../shared/coordinationPlanning.js';
import {clone,datesBetween,destinationInfo,kmBetween,validateItinerary,type Place,type PlanItem,type TripData} from '../../shared/travel.js';
import type {JourneyDraft,JourneyResearch} from '../../shared/journey.js';

type Coordinate={latitude:number;longitude:number};
type RouteLookup=(from:Coordinate,to:Coordinate,at:string,signal:AbortSignal,car:boolean)=>Promise<RouteObservation>;
interface Day { date:string; start:number; end:number; rainy:boolean; locks:PlanItem[]; places:Place[] }
const time=(minutes:number)=>String(Math.floor(minutes/60)).padStart(2,'0')+':'+String(minutes%60).padStart(2,'0');
const minutes=(clock:string)=>Number(clock.slice(0,2))*60+Number(clock.slice(3,5));
const point=(place:{latitude:number|null;longitude:number|null}):Coordinate|null=>
  place.latitude!==null&&place.longitude!==null?{latitude:place.latitude,longitude:place.longitude}:null;
const cityKey=(city:string)=>city.split(',')[0].normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().trim();

function distance(a:Place,b:Place):number {
  const left=point(a),right=point(b);
  return left&&right?kmBetween(left,right):a.base===b.base?0:10;
}

export async function designJourney(
  trip:TripData,research:JourneyResearch,baseVersion:number,route:RouteLookup,signal:AbortSignal,now=new Date(),
  {keepExisting=false,selectedOnly=false,day:targetDay,placeIds}:{keepExisting?:boolean;selectedOnly?:boolean;day?:string;placeIds?:string[]}={},
):Promise<JourneyDraft> {
  const dates=datesBetween(trip.startDate,trip.endDate),checkedAt=now.toISOString();
  const pins=trip.scheduleDetails?.placeDays??{};
  const mode=trip.scheduleDetails?.transportMode??research.recommendation;
  const outward=research.tickets.find(ticket=>ticket.mode===mode&&ticket.direction==='outbound')?.arrive;
  const returning=research.tickets.find(ticket=>ticket.mode===mode&&ticket.direction==='return')?.depart;
  const allowance=mode==='flight'?120:60;
  const limit=trip.pace==='relaxed'?2:trip.pace==='active'?4:3;
  const warnings:string[]=[];
  const city=trip.customDestination?.city??destinationInfo[trip.destination].local;
  const aliases=[cityKey(city),cityKey(destinationInfo[trip.destination].name)];
  const localDeparture=aliases.includes(cityKey(trip.departure));
  const localReturn=aliases.includes(cityKey(trip.scheduleDetails?.returnTo??trip.departure));
  if(!outward&&!localDeparture||!returning&&!localReturn)warnings.push('部分往返班次仍需核对，出发日和返程日已留出时间。');
  const kept=clone(keepExisting?(trip.candidate??trip.itinerary):trip.itinerary.filter(item=>item.locked));
  const days:Day[]=dates.map((date,index)=>{
    const forecast=research.weather?.days.find(day=>day.date===date&&day.kind==='forecast');
    const start=outward?(date<outward.date?1440:date===outward.date?Math.max(9*60,minutes(outward.time)+allowance):9*60):
      index===0&&!localDeparture?(dates.length===1?11:15)*60:9*60;
    const end=returning?(date>returning.date?0:date===returning.date?Math.min(19*60,minutes(returning.time)-allowance):19*60):
      index===dates.length-1&&!localReturn?(dates.length===1?16:13)*60:19*60;
    return {date,start,end,rainy:!!forecast&&((forecast.rain??0)>=3||(forecast.code??0)>=51),
      locks:kept.filter(item=>item.date===date).sort((a,b)=>a.start.localeCompare(b.start)),places:[]};
  });
  if(days.some(day=>day.locks.some(item=>outward&&minutes(item.start)<day.start||returning&&minutes(item.start)+item.durationMinutes>day.end))){
    warnings.push('部分保留的安排与往返时间有冲突，请核对班次。');
  }
  if(dates.some(date=>!research.weather?.days.some(day=>day.date===date&&day.kind==='forecast'))){
    warnings.push('部分日期尚无预报。天气可查时可重新编排，户外景点请保留室内备选。');
  }
  const eligible=research.places.filter(place=>(!placeIds||placeIds.includes(place.id))&&trip.selected[place.id]!=='skip'&&!kept.some(item=>item.placeId===place.id));
  const explicit=eligible.filter(place=>trip.selected[place.id]==='must'||trip.selected[place.id]==='want')
    .sort((a,b)=>Number(!!pins[b.id])-Number(!!pins[a.id])||Number(trip.selected[b.id]==='must')-Number(trip.selected[a.id]==='must'));
  const capacity=days.filter(day=>day.end>day.start+60).length*limit-kept.length;
  const pool=selectedOnly?explicit:[...explicit,...eligible.filter(place=>!trip.selected[place.id])].slice(0,Math.max(explicit.length,capacity+4));
  function tentativeLoad(day:Day){return day.places.reduce((total,place)=>total+place.durationMinutes+40,0);}
  const unavailable=new Set(Object.keys(trip.selected).filter(id=>(!placeIds||placeIds.includes(id))&&trip.selected[id]==='must'&&!research.places.some(place=>place.id===id)&&!kept.some(item=>item.placeId===id))
    .map(id=>trip.itinerary.find(item=>item.placeId===id)?.name??trip.candidate?.find(item=>item.placeId===id)?.name??'待核实的地图景点'));
  for(const item of kept)if(item.locked&&item.placeId&&pins[item.placeId]&&pins[item.placeId]!==item.date)warnings.push('保留已锁定的景点日期：'+item.name+'。');
  for(const place of pool){
    if(!trip.selected[place.id]&&days.reduce((sum,day)=>sum+day.places.length,0)>=capacity)break;
    const valid=days.filter(day=>{
      if(targetDay&&targetDay!==day.date)return false;
      if(keepExisting&&day.locks.length&&!trip.selected[place.id])return false;
      const season=Number(day.date.slice(5,7));
      const earliest=Math.max(day.start,...day.locks.map(item=>minutes(item.start)+item.durationMinutes+20));
      return (!pins[place.id]||pins[place.id]===day.date)&&(place.seasons.length===0||place.seasons.includes(season))&&day.places.length+day.locks.length<limit&&
        earliest+tentativeLoad(day)+place.durationMinutes<=day.end;
    });
    const score=(day:Day)=>{
      const other=day.places.at(-1);
      const stay=trip.stays.find(item=>item.confirmed&&item.checkIn<=day.date&&item.checkOut>day.date);
      const center=stay&&point(stay),location=point(place);
      return (day.rainy&&place.weatherSensitive?140:0)+(other?Math.min(100,distance(other,place)*4)+10:0)
        +(center&&location?Math.min(40,kmBetween(center,location)):0);
    };
    const selected=valid.sort((a,b)=>score(a)-score(b))[0];
    if(selected)selected.places.push(place);
    else if(trip.selected[place.id]==='must'||pins[place.id])unavailable.add(place.name);
  }
  let remainingRoutes=10;
  const perDay=await Promise.all(days.map(async day=>{
    const scheduled=[...day.locks];
    let last=scheduled.at(-1);
    let cursor=Math.max(day.start,last?minutes(last.start)+last.durationMinutes:day.start);
    let previous=last&&point(last);
    for(const place of day.places){
      signal.throwIfAborted();
      const target=point(place);
      let connected:RouteObservation|undefined;
      if(last&&previous&&target&&remainingRoutes>0){
        remainingRoutes--;
        try{connected=await route(previous,target,zonedInstant(day.date,time(cursor),trip.timeZone),signal,trip.scheduleDetails?.localTransport==='car');}
        catch{signal.throwIfAborted();}
      }
      const transfer=last?(connected?.minutes!=null?connected.minutes+12:45):0;
      const start=cursor+transfer;
      if(start+place.durationMinutes>day.end){
        if(trip.selected[place.id]==='must'||pins[place.id])unavailable.add(place.name);
        continue;
      }
      const item:PlanItem={id:'journey-'+place.id+'-'+day.date,placeId:place.id,name:place.name,date:day.date,
        start:time(start),durationMinutes:place.durationMinutes,latitude:place.latitude,longitude:place.longitude,
        locked:false,note:'',reason:place.durationBasis,source:place.source,
        transport:{mode:connected?.minutes!=null?connected.mode:last?'接驳待核实':'',minutes:connected?.minutes??null,
          basis:connected?.minutes!=null?'Google Maps · 路线用时参考':last?'预留 45 分钟，班次和时间待核实':'',checkedAt},
      };
      scheduled.push(item);last=item;previous=target;cursor=start+place.durationMinutes;
    }
    return scheduled;
  }));
  const items=perDay.flat().sort((a,b)=>(a.date+a.start).localeCompare(b.date+b.start));
  if(unavailable.size)warnings.push('待安排必去景点：'+[...unavailable].join('、')+'。可延长停留时间或放宽当天时段。');
  if(items.some(item=>item.transport.mode==='接驳待核实'))warnings.push('部分接驳尚无对应班次，用时为规划预留。');
  const fares=research.tickets.filter(ticket=>ticket.mode===mode).map(ticket=>{
    const personal=ticket.passFare?ticket.passFare.payable:ticket.fare;
    if(!personal||(personal.amount!==0&&personal.currency!==trip.currency))return null;
    if(trip.travelerCount===1)return personal.amount;
    return ticket.fare?.currency===trip.currency?personal.amount+(trip.travelerCount-1)*ticket.fare.amount:null;
  });
  if(trip.budget!==null&&trip.memberCountConfirmed&&fares.length===2&&fares.every(f=>f!==null)&&fares.reduce<number>((sum,f)=>sum+(f??0),0)>trip.budget){
    warnings.push('目前查到的往返参考票价合计已超过本次预算。');
  }
  if(!items.length)warnings.push('当前往返时间或景点条件没有可用的游览时段。');
  validateItinerary(trip,items);
  const stayArea=trip.scheduleDetails?.stayArea??research.areas[0]?.name;
  return {baseVersion,items,warnings,reason:'依据往返抵达和离开时间、目的地天气、必去景点与当地接驳编排。',
    ...(mode==='train'||mode==='flight'?{recommendedMode:mode}:{}),...(stayArea?{stayArea}:{})};
}

import { config } from '../config.js';
import { combineSignals } from '../utils/abort.js';
import type { TransitLeg } from '../../shared/exchangeIdeas.js';

type Waypoint = { location: { latLng: { latitude:number; longitude:number } } } | { address:string };
type TransitMode = 'rail' | 'bus' | 'ferry' | 'any';
const railTypes = new Set(['RAIL','HEAVY_RAIL','COMMUTER_TRAIN','HIGH_SPEED_TRAIN','LONG_DISTANCE_TRAIN','REGIONAL_TRAIN']);
const cityRailTypes = new Set(['SUBWAY','METRO_RAIL','TRAM','LIGHT_RAIL','MONORAIL']);

import type {FareLeg} from '../../shared/transportPasses.js';
import {localDate} from '../../shared/travel.js';

interface TransitDetails {
  stopDetails?: { departureTime?:string; arrivalTime?:string; departureStop?:{name?:string}; arrivalStop?:{name?:string} };
  localizedValues?: { departureTime?:{timeZone?:string}; arrivalTime?:{timeZone?:string} };
  transitLine?: { name?:string; nameShort?:string; agencies?:{name?:string}[]; vehicle?:{type?:string} };
}
interface GoogleRoute {
  duration?:string;
  polyline?:{encodedPolyline?:string};
  legs?:{steps?:{transitDetails?:TransitDetails}[]}[];
  travelAdvisory?: { transitFare?: { units?:string; nanos?:number; currencyCode?:string } };
}
export interface TransitConnection extends TransitLeg {
  departureZone?:string;
  arrivalZone?:string;
  changes:number;
  fareLegs?:FareLeg[];
  fare:{amount:number;currency:string}|null;
}

function parseTransitRoute(route:GoogleRoute, mode:TransitMode):TransitConnection|null {
  const steps=route.legs?.flatMap(leg=>leg.steps??[]).flatMap(step=>step.transitDetails?[step.transitDetails]:[])??[];
  const modes=steps.map(step=>step.transitLine?.vehicle?.type??'');
  if(!steps.length)return null;
  if(mode==='rail'&&(!modes.some(type=>railTypes.has(type))||modes.some(type=>!railTypes.has(type)&&!cityRailTypes.has(type))))return null;
  if(mode==='bus'&&!modes.some(type=>type==='BUS'||type==='INTERCITY_BUS'))return null;
  if(mode==='ferry'&&!modes.includes('FERRY'))return null;

  const first=steps[0].stopDetails,last=steps.at(-1)?.stopDetails;
  const departure=first?.departureTime,arrival=last?.arrivalTime,from=first?.departureStop?.name,to=last?.arrivalStop?.name;
  if(!departure||!arrival||!from||!to)return null;
  const rideMinutes=Math.ceil((Date.parse(arrival)-Date.parse(departure))/60000);
  if(!Number.isFinite(rideMinutes)||rideMinutes<=0)return null;
  const fullMinutes=Math.ceil(Number.parseFloat(route.duration??'')/60);
  const raw=route.travelAdvisory?.transitFare;
  const amount=Number(raw?.units??0)+Number(raw?.nanos??0)/1e9;
  const fare=raw?.currencyCode&&/^[A-Z]{3}$/.test(raw.currencyCode)&&(raw.units!==undefined||raw.nanos!==undefined)&&Number.isFinite(amount)&&amount>=0
    ?{amount,currency:raw.currencyCode}:null;
  return {from,to,departure,arrival,
    minutes:mode==='any'&&Number.isFinite(fullMinutes)?Math.max(fullMinutes,rideMinutes):rideMinutes,
    departureZone:steps[0].localizedValues?.departureTime?.timeZone,
    arrivalZone:steps.at(-1)?.localizedValues?.arrivalTime?.timeZone,
    fareLegs:steps.map(step=>{
      const stops=step.stopDetails, line=step.transitLine;
      const start=stops?.departureTime, end=stops?.arrivalTime;
      const zone=step.localizedValues?.departureTime?.timeZone, endZone=step.localizedValues?.arrivalTime?.timeZone;
      const clock=(value:string,zone:string)=>new Intl.DateTimeFormat('en-GB',{timeZone:zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(value));
      return {from:stops?.departureStop?.name||'',to:stops?.arrivalStop?.name||'',date:start&&zone?localDate(new Date(start),zone):'',
        time:start&&zone?clock(start,zone):undefined,endDate:end&&endZone?localDate(new Date(end),endZone):undefined,
        endTime:end&&endZone?clock(end,endZone):undefined,line:line?.nameShort||line?.name||'',agency:line?.agencies?.map(a=>a.name).join(' / ')||'',
        vehicle:line?.vehicle?.type||'',fare:steps.length===1?fare:null};
    }),
    changes:steps.length-1,
    lines:[...new Set(steps.map(step=>step.transitLine?.nameShort||step.transitLine?.name||'').filter(Boolean))],
    encodedPath:route.polyline?.encodedPolyline||'',fare,
  };
}

export async function lookupTransit(from:Waypoint,to:Waypoint,request:{
  time:string;arrival?:boolean;mode:TransitMode;alternatives?:boolean;path?:boolean;signal?:AbortSignal
}):Promise<TransitConnection[]> {
  if(!config.geocoding.googleKey)return [];
  const {mode,time,signal}=request;
  const allowed=mode==='rail'?['RAIL']:mode==='bus'?['BUS']:undefined;
  try {
    const response=await fetch('https://routes.googleapis.com/directions/v2:computeRoutes',{
      method:'POST',
      headers:{'Content-Type':'application/json','X-Goog-Api-Key':config.geocoding.googleKey,
        'X-Goog-FieldMask':['routes.duration','routes.legs.steps.transitDetails',
          ...(request.path?['routes.polyline.encodedPolyline']:['routes.travelAdvisory.transitFare'])].join(',')},
      body:JSON.stringify({origin:from,destination:to,[request.arrival?'arrivalTime':'departureTime']:time,languageCode:'en',travelMode:'TRANSIT',
        ...(allowed?{transitPreferences:{allowedTravelModes:allowed}}:{}),...(request.alternatives?{computeAlternativeRoutes:true}:{})}),
      redirect:'error',
      signal:combineSignals(signal,AbortSignal.timeout(8500)),
    });
    if(!response.ok)return [];
    const data=await response.json() as {routes?:GoogleRoute[]};
    return (data.routes??[]).flatMap(route=>{
      const leg=parseTransitRoute(route,mode);
      return leg?[leg]:[];
    });
  } catch {
    signal?.throwIfAborted();
    return [];
  }
}

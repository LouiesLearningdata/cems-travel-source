import {zonedInstant} from '../../shared/coordinationPlanning.js'
import {pricePassLegs,totalPassFare,type FareLeg,type OwnedPass,type TicketPassFare} from '../../shared/transportPasses.js'
import type {TripData} from '../../shared/travel.js'
import {lookupTransit} from '../tools/transit.js'
import {tripTransport} from './transportTickets.js'

export interface JourneyFareRow extends TicketPassFare {from:string;to:string;date:string;standard:FareLeg['fare']}
export async function itineraryFares(trip:TripData,passes:OwnedPass[],candidate:boolean,signal:AbortSignal):Promise<JourneyFareRow[]> {
  const stops=[...(candidate?trip.candidate??[]:trip.itinerary)].sort((a,b)=>(a.date+a.start).localeCompare(b.date+b.start))
  const mainMode=trip.scheduleDetails?.transportMode??'train'
  const transfers=tripTransport(trip,{direction:'roundtrip',mode:mainMode},signal)
  const rows:JourneyFareRow[]=stops.slice(1).map((to,i)=>({from:stops[i].name,to:to.name,date:to.date,standard:null,legs:[],payable:null}))
  const routeLegs:FareLeg[][]=rows.map(()=>[])
  let next=0
  async function lookup(){
    while(next<rows.length){
      signal.throwIfAborted()
      const i=next++,from=stops[i],to=stops[i+1],row=rows[i]
      if([from.latitude,from.longitude,to.latitude,to.longitude].includes(null)||trip.scheduleDetails?.localTransport==='car')continue
      const point=(p:typeof from)=>({location:{latLng:{latitude:p.latitude!,longitude:p.longitude!}}})
      const cutoff=zonedInstant(to.date,to.start,trip.timeZone)
      const routes=await lookupTransit(point(from),point(to),{time:cutoff,arrival:true,mode:'any',signal})
      const ready=Date.parse(zonedInstant(from.date,from.start,trip.timeZone))+from.durationMinutes*60000
      const route=routes.find(r=>Date.parse(r.arrival)<=Date.parse(cutoff)&&Date.parse(r.departure)>=ready)
      if(route){row.standard=route.fare;routeLegs[i]=route.fareLegs??[]}
    }
  }
  const [main]=await Promise.all([transfers,...Array.from({length:Math.min(4,rows.length)},lookup)])
  for(const ticket of main.tickets){
    const row={from:ticket.from,to:ticket.to,date:ticket.date,standard:ticket.fare,legs:[],payable:ticket.fare}
    if(ticket.direction==='outbound'){rows.unshift(row);routeLegs.unshift(ticket.legs??[])}
    else{rows.push(row);routeLegs.push(ticket.legs??[])}
  }
  const priced=pricePassLegs(routeLegs.flat(),passes)
  let offset=0
  for(const [i,row] of rows.entries()){
    row.legs=priced.slice(offset,offset+routeLegs[i].length);offset+=row.legs.length
    row.payable=row.legs.length?totalPassFare(row.legs,row.standard):row.standard
  }
  return rows
}

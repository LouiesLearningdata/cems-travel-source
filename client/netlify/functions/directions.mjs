/** Same-origin, non-caching Google directions proxy. Coordinates stay out of query URLs. */
const headers = { 'Content-Type':'application/json', 'Cache-Control':'no-store' }
const valid = point => point && typeof point.lat==='number' && Number.isFinite(point.lat) && Math.abs(point.lat)<=90 && typeof point.lon==='number' && Number.isFinite(point.lon) && Math.abs(point.lon)<=180
const modes = {walking:'WALK',driving:'DRIVE',bicycling:'BICYCLE',transit:'TRANSIT'}
export async function handler(event) {
  const send = (body,statusCode=200)=>({statusCode,headers,body:JSON.stringify(body)})
  if(event.httpMethod!=='POST')return send({status:'INVALID_REQUEST'},405)
  let input
  try{if((event.body||'').length>4000)return send({status:'INVALID_REQUEST'},400);input=JSON.parse(event.body||'{}')}catch{return send({status:'INVALID_REQUEST'},400)}
  if(!valid(input.from)||!valid(input.to)||!Object.hasOwn(modes,input.mode))return send({status:'INVALID_REQUEST'},400)
  const key=process.env.GOOGLE_MAPS_KEY||''
  if(!key)return send({status:'REQUEST_DENIED',reason:'not_configured'})
  try{
    const response=await fetch('https://routes.googleapis.com/directions/v2:computeRoutes',{
      method:'POST',headers:{'Content-Type':'application/json','X-Goog-Api-Key':key,'X-Goog-FieldMask':'routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline'+(input.mode==='transit'?',routes.legs.steps.transitDetails':'')},
      body:JSON.stringify({origin:{location:{latLng:{latitude:input.from.lat,longitude:input.from.lon}}},destination:{location:{latLng:{latitude:input.to.lat,longitude:input.to.lon}}},travelMode:modes[input.mode],languageCode:'en',units:'METRIC',...(input.mode==='driving'?{routingPreference:'TRAFFIC_AWARE'}:{})}),
      signal:AbortSignal.timeout(10000),
    })
    const data=await response.json()
    const route=data.routes?.[0],duration=Number.parseFloat(route?.duration||'')
    if(response.ok&&route?.polyline?.encodedPolyline&&Number.isFinite(duration))return send({status:'OK',routes:[{overview_polyline:{points:route.polyline.encodedPolyline},legs:[{distance:{value:route.distanceMeters||0},duration:{value:duration},steps:(route.legs||[]).flatMap(leg=>(leg.steps||[]).filter(step=>step.transitDetails).map(step=>({travel_mode:'TRANSIT',transit_details:{line:{short_name:step.transitDetails.transitLine?.nameShort||step.transitDetails.transitLine?.name||''}}})))}]}]})
    if(response.ok&&!route)return send({status:'ZERO_RESULTS'})
    // Existing projects can still have only the legacy Directions API enabled.
    const params=new URLSearchParams({origin:`${input.from.lat},${input.from.lon}`,destination:`${input.to.lat},${input.to.lon}`,mode:input.mode,language:'en',key,...(input.mode==='transit'?{departure_time:'now'}:{})})
    const legacy=await fetch('https://maps.googleapis.com/maps/api/directions/json?'+params,{signal:AbortSignal.timeout(10000)})
    const result=await legacy.json(),hit=result.routes?.[0],leg=hit?.legs?.[0]
    if(legacy.ok&&result.status==='OK'&&hit?.overview_polyline?.points&&leg)return send({status:'OK',routes:[{overview_polyline:{points:hit.overview_polyline.points},summary:hit.summary||'',legs:[{distance:leg.distance,duration:leg.duration,departure_time:leg.departure_time,arrival_time:leg.arrival_time,steps:(leg.steps||[]).filter(step=>step.travel_mode==='TRANSIT').map(step=>({travel_mode:'TRANSIT',transit_details:{line:{short_name:step.transit_details?.line?.short_name||step.transit_details?.line?.name||''}}}))}]}]})
    return send({status:result.status==='ZERO_RESULTS'?'ZERO_RESULTS':'REQUEST_DENIED',reason:result.status==='ZERO_RESULTS'?'no_route':'provider_unavailable'})
  }catch{return send({status:'UNKNOWN_ERROR',reason:'provider_unavailable'})}
}

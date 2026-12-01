export const passCatalog = {
  global: {name:'Interrail / Eurail Global Pass', url:'https://www.interrail.com/en/interrail-passes/global-pass'},
  swiss: {name:'Swiss Travel Pass', url:'https://www.sbb.ch/en/offers/buy-swiss-travel-pass'},
  'swiss-flex': {name:'Swiss Travel Pass Flex', url:'https://www.sbb.ch/en/offers/buy-swiss-travel-pass'},
  half: {name:'Swiss Half Fare Card', url:'https://www.sbb.ch/en/offers/swiss-half-fare-card'},
  halbtax: {name:'Half Fare Travelcard (Halbtax)', url:'https://www.sbb.ch/en/offers/half-fare-travelcard'},
  zurich: {name:'Zürich Card', url:'https://www.zuerich.com/en/zurich-card-city-guide-app/zurich-card/questions-and-answers-about-the-zc'},
  paris: {name:'Navigo Semaine · zones 1–5', url:'https://www.iledefrance-mobilites.fr/en/titres-et-tarifs/detail/forfait-navigo-semaine'},
} as const
export type PassProduct = keyof typeof passCatalog
export interface OwnedPass {
  id:string; product:PassProduct; starts:string|null; ends:string|null; activate_by:string|null
  days_left:number|null; version:number
  /** Not stored or entered. Derived from the exchange semester's country: Interrail cannot be used freely there. */
  residence?:string|null
}
/** Interrail's home-country rule uses the country the student lives in during the exchange. */
export function withResidence(passes:OwnedPass[],country:string|null|undefined):OwnedPass[] {
  const code=/^[A-Za-z]{2}$/.test(country??'')?country!.toUpperCase():null
  return passes.map(p=>({...p,residence:p.product==='global'?code:null}))
}
export interface Money {amount:number; currency:string}
export interface FareLeg {
  from:string; to:string; date:string; time?:string; endDate?:string; endTime?:string
  line:string; agency:string; vehicle:string; fare:Money|null
}
export interface PassFare {
  leg:FareLeg; product?:PassProduct; payable:Money|null; status:'covered'|'half'|'check'|'standard'; travelDay?:boolean
}
export interface TicketPassFare {legs:PassFare[]; payable:Money|null}
const normalize=(s:string)=>s.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().replace(/[.,’']/g,'').replace(/\s+/g,' ').trim()
const swissStations=new Map(Object.entries({
  'st gallen':'SG','sankt gallen':'SG','圣加仑':'SG','聖加侖':'SG','zurich hb':'ZH','zurich':'ZH','苏黎世':'ZH','蘇黎世':'ZH',
  'zurich flughafen':'ZRH','zurich airport':'ZRH','zrh':'ZRH','basel sbb':'BS','basel':'BS','巴塞尔':'BS','巴塞爾':'BS',
  'geneve':'GE','geneva':'GE','日内瓦':'GE','日內瓦':'GE','geneve-aeroport':'GVA','geneva airport':'GVA',
  'bern':'BE','伯尔尼':'BE','lausanne':'LS','洛桑':'LS','luzern':'LU','lucerne':'LU','卢塞恩':'LU',
  'winterthur':'WT','olten':'OL','fribourg/freiburg':'FR','zug':'ZG','interlaken ost':'IO','interlaken west':'IW',
}))
function station(s:string){return swissStations.get(normalize(s))}
const swissAgency=/\b(?:sbb|cff|ffs|schweizerische bundesbahnen|swiss federal railways)\b/i
const regionalLine=/^(?:(?:IC|IR|RE|S|R)\s?\d{1,3}|InterCity|InterRegio|RegioExpress)$/i
function validity(p:OwnedPass,l:FareLeg) {
  if(!l.date||!p.starts||!p.ends||p.days_left===0)return false
  const start=p.starts.slice(0,16),end=p.ends.slice(0,16)
  // Unknown boarding times cannot establish coverage on a partial first/last day.
  return start<=l.date+'T'+(l.time||'00:00') && end>=(l.endDate||l.date)+'T'+(l.endTime||'23:59')
}
function parisAirportLine(l:FareLeg) {
  // Specific, verified airport corridors. Unknown intermediate stations stay unpriced.
  const stations=[normalize(l.from),normalize(l.to)]
  if(/^(ratp|régie autonome des transports parisiens)$/i.test(l.agency)&&/^(SUBWAY|METRO_RAIL)$/.test(l.vehicle)&&/^(?:M(?:étro)?\s*)?(?:[1-9]|1[0-4])(?:bis)?$/i.test(l.line))return true
  const city=stations.some(s=>/^(chatelet( - | )les halles|gare du nord|saint-michel notre-dame|chatelet|gare de lyon|saint-lazare)$/.test(s))
  if(!city||!/(ratp|sncf|rer)/i.test(l.agency))return false
  return /^(rer\s*)?b$/i.test(l.line)&&stations.some(s=>/^(aeroport charles de gaulle [12]|charles de gaulle airport)/.test(s))
    || /^(metro\s*)?14$/i.test(l.line)&&stations.includes('aeroport dorly')
}
function benefit(p:OwnedPass,l:FareLeg):'covered'|'half'|undefined {
  if(!validity(p,l))return
  if(p.product==='paris')return parisAirportLine(l)?'covered':undefined
  if(p.product==='global'&&p.residence){
    if(!['RAIL','COMMUTER_TRAIN','HEAVY_RAIL','REGIONAL_TRAIN','LONG_DISTANCE_TRAIN','HIGH_SPEED_TRAIN'].includes(l.vehicle))return
    const pair=[normalize(l.from),normalize(l.to)]
    const borderStations=['basel sbb','basel bad bf','freiburg (breisgau) hbf','mullheim (baden)','weil am rhein']
    if(!['DE','CH'].includes(p.residence)&&/db regio|deutsche bahn/i.test(l.agency)&&/^RE\s?7$/i.test(l.line)&&pair.every(s=>borderStations.includes(s)))return 'covered'
    if(p.residence!=='DE'&&/db regio|deutsche bahn|s-bahn berlin/i.test(l.agency)&&/^(S|RE|RB)\s?\d{1,3}$|^FEX$/i.test(l.line)&&pair.every(s=>/^(berlin|flughafen ber|potsdam)(?: |$)/.test(s)))return 'covered'
    if(p.residence!=='AT'&&/öbb|austrian federal railways/i.test(l.agency)&&/^S\s?7$/i.test(l.line)&&pair.every(s=>/^(wien|flughafen wien|schwechat)(?: |$)/.test(s)))return 'covered'
  }
  const zurichTram=/vbz|verkehrsbetriebe zürich/i.test(l.agency)&&l.vehicle==='TRAM'&&[l.from,l.to].every(s=>/^zurich,? /.test(normalize(s)))&&/^\d{1,2}$/.test(l.line)
  if(zurichTram&&['swiss','swiss-flex','zurich'].includes(p.product))return 'covered'
  const a=station(l.from),b=station(l.to)
  if(!['RAIL','COMMUTER_TRAIN','HEAVY_RAIL','REGIONAL_TRAIN','LONG_DISTANCE_TRAIN','HIGH_SPEED_TRAIN'].includes(l.vehicle)||!a||!b||a===b||!swissAgency.test(l.agency)||!regionalLine.test(l.line))return
  if(p.product==='zurich')return [a,b].sort().join('/')==='ZH/ZRH'?'covered':undefined
  // Domestic Interrail use depends on residence and remaining in/out journeys.
  if(p.product==='global'&&(!p.residence||p.residence==='CH'))return
  return p.product==='half'||p.product==='halbtax'?'half':'covered'
}
function bestFixed(leg:FareLeg,passes:OwnedPass[]):PassFare {
  const choices=passes.filter(p=>p.days_left===null&&benefit(p,leg))
  const pass=choices.find(p=>benefit(p,leg)==='covered')??choices[0]
  if(!pass)return {leg,status:passes.some(p=>validity(p,leg))?'check':'standard',payable:passes.some(p=>validity(p,leg))?null:leg.fare}
  if(benefit(pass,leg)==='covered')return {leg,product:pass.product,status:'covered',payable:{amount:0,currency:leg.fare?.currency|| (swissStations.has(normalize(leg.from))?'CHF':'EUR')}}
  return {leg,product:pass.product,status:'half',payable:leg.fare?{currency:leg.fare.currency,amount:Math.round(leg.fare.amount*50)/100}:null}
}
/** Recommend use by travel date. Computing a quote never consumes a day in the wallet. */
export function pricePassLegs(legs:FareLeg[],passes:OwnedPass[]):PassFare[] {
  const result=legs.map(l=>bestFixed(l,passes))
  for(const pass of passes.filter(p=>p.days_left!==null).sort((a,b)=>(a.ends||'').localeCompare(b.ends||'')||a.id.localeCompare(b.id))){
    const knownCurrencies=new Set(result.filter(r=>r.status!=='covered'&&benefit(pass,r.leg)==='covered').map(r=>(r.payable??r.leg.fare)?.currency).filter(Boolean))
    const days=new Map<string,{indexes:number[];saving:number}>()
    for(const [i,row] of result.entries()){
      if(row.status==='covered'||benefit(pass,row.leg)!=='covered')continue
      const day=days.get(row.leg.date)??{indexes:[],saving:0}
      day.indexes.push(i)
      // Compare like currencies only. Equal or unknown savings keep chronological order.
      const baseline=row.payable??row.leg.fare
      if(baseline&&knownCurrencies.size===1)day.saving+=baseline.amount
      days.set(row.leg.date,day)
    }
    const ranked=[...days].sort(([a,x],[b,y])=>y.saving-x.saving||a.localeCompare(b))
    for(const [,day] of ranked.slice(0,pass.days_left!))for(const i of day.indexes){
      result[i]={leg:legs[i],product:pass.product,status:'covered',payable:{amount:0,currency:legs[i].fare?.currency||(station(legs[i].from)?'CHF':'EUR')},travelDay:true}
    }
    for(const [,day] of ranked.slice(pass.days_left!))for(const i of day.indexes){
      if(!result[i].product)result[i]={leg:legs[i],status:'standard',payable:legs[i].fare}
    }
  }
  return result
}
export function totalPassFare(rows:PassFare[],whole:Money|null):Money|null {
  if(!rows.length)return null
  if(rows.every(r=>r.status==='standard'))return whole
  if(whole&&rows.every(r=>r.status==='half'))return {amount:Math.round(whole.amount*50)/100,currency:whole.currency}
  if(rows.some(r=>!r.payable))return null
  const currency=rows.find(r=>r.payable!.amount>0)?.payable!.currency??whole?.currency??rows[0].payable!.currency
  if(rows.some(r=>r.payable!.amount>0&&r.payable!.currency!==currency))return null
  return {currency,amount:Math.round(rows.reduce((sum,r)=>sum+r.payable!.amount,0)*100)/100}
}
export interface AccessAirport {code:string; via:string; source:string}
export function accessAirports(origin:string,date:string,passes:OwnedPass[]):AccessAirport[] {
  const city=normalize(origin.split(/[,，]/)[0]),ch=station(city)
  const active=passes.filter(p=>p.starts&&p.ends&&p.starts.slice(0,10)<=date&&p.ends.slice(0,10)>=date&&p.days_left!==0)
  if(/^(paris|巴黎)$/.test(city)&&active.some(p=>p.product==='paris'))return [
    {code:'CDG',via:'RER B',source:passCatalog.paris.url},{code:'ORY',via:'Métro 14',source:passCatalog.paris.url}]
  if(/^(berlin|柏林|vienna|wien|维也纳|維也納)$/.test(city)){
    const berlin=/berlin|柏林/.test(city)
    if(active.some(p=>p.product==='global'&&p.residence&&p.residence!==(berlin?'DE':'AT')))return [berlin?
      {code:'BER',via:'Berlin Hbf → BER',source:'https://ber.berlin-airport.de/en/orientation/getting-here/public-transport.html'}:
      {code:'VIE',via:'Wien Mitte → Flughafen Wien (S7)',source:'https://www.oebb.at/en/regionale-angebote/ueberregionale-angebote/anreise-zum-flughafen/anreise-wien'}]
  }
  if(!ch)return []
  const national=active.some(p=>['swiss','swiss-flex','half','halbtax'].includes(p.product)||p.product==='global'&&p.residence&&p.residence!=='CH')
  if(!national&&!(ch==='ZH'&&active.some(p=>p.product==='zurich')))return []
  const codes=!national?['ZRH']:['GE','LS','GVA'].includes(ch)?['GVA','BSL']:['ZRH','BSL']
  return codes.map(code=>code==='BSL'?{code,via:'Basel SBB + BVB Bus 50',source:'https://www.euroairport.com/en/transport'}:
    {code,via:code==='ZRH'?'SBB → Zürich Flughafen':'SBB → Genève-Aéroport',source:passCatalog.swiss.url})
}

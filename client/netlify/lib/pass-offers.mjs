// Each expression identifies one fare type, rather than the cheapest number on the page.
const tourism='https://www.myswitzerland.com'
export const passSources=[
  {product:'global',url:'https://www.interrail.com/en/terms-conditions/promo-terms-conditions'},
  {product:'swiss',label:'Adult · 3 days · 2nd class',url:tourism+'/en-us/planning/transport-accommodation/tickets-public-transportation/swiss-travel-pass/',pattern:/Prices\s*[–-]\s*Adult.{0,140}?2nd class\s+1st class\s+3 days\s+CHF\s*([\d.]+)/i},
  {product:'swiss-flex',label:'Adult · 3 days in 1 month · 2nd class',url:tourism+'/en-ca/planning/transport-accommodation/tickets-public-transport/swiss-travel-pass-flex/',pattern:/Prices\s*[–-]\s*Adult.{0,140}?2nd class\s+1st class\s+3 days (?:within|in) 1 month\s+CHF\s*([\d.]+)/i},
  {product:'half',label:'Swiss Half Fare Card · 1 month',url:tourism+'/en-ch/planning/transport-accommodation/tickets-public-transport/',pattern:/Swiss Half Fare Card\s+Up to 50% discount.{0,350}?CHF\s*([\d.]+)\s+Order now/i},
  {product:'halbtax',label:'Adult · 1 year',url:'https://www.bls.ch/en/fahren/fahrausweise/abonnemente/halbtax',pattern:/For Adults in CHF New purchase price Loyalty award from the 2nd year\s+(\d+(?:\.\d{2})?)/i},
  {product:'zurich',label:'Adult · 24h',url:'https://www.zvv.ch/en/travelcards-and-tickets/other-offers/zuerich-card.html',pattern:/Validity\s+Adult\s+Child.{0,35}?24 hours\s+([\d.]+)/i},
  {product:'paris',label:'Navigo Semaine · zones 1–5',url:'https://data.iledefrance.fr/api/explore/v2.1/catalog/datasets/description-et-tarif-des-titres-de-transport-en-ile-de-france/records?limit=100',fallback:'https://www.ratp.fr/en/titres-et-tarifs/weekly-navigo-travel-passes',pattern:/(?:All zones 1 to 5|All zones)\s*[€]?\s*(\d+[.,]\d{2})(?:\s*€)?/i},
]
const plain=html=>html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,' ').replace(/<[^>]+>/g,' ').replace(/&(?:nbsp|#160|#xa0);/gi,' ').replace(/&euro;/gi,'€').replace(/&ndash;/g,'–').replace(/\s+/g,' ').trim()
function instant(day,clock,summer){
  const time=Date.parse(day+' '+clock+' GMT'+(summer?'+0200':'+0100'))
  if(!Number.isFinite(time))throw Error('Invalid campaign date')
  return new Date(time).toISOString()
}
export function passObservation(source,html,now=new Date()){
  const data={p_product:source.product,p_checked:now.toISOString(),p_url:source.url,p_price:null,
    p_label:source.label??'Global Pass',p_currency:source.product==='paris'?'EUR':'CHF',p_promo:null,p_starts:null,p_ends:null,p_months:null}
  if(source.product!=='global'){
    let match
    if(source.product==='paris'&&source.url.startsWith('https://data.iledefrance.fr/')){
      const row=JSON.parse(html).results?.find(item=>item.product_name==='Forfait Navigo Semaine'&&item.price_period==='par semaine'&&item.price_indication==='toutes zones')
      match=row?.price?.match(/^(\d+[.,]\d{2})\s*€$/)
      data.p_url='https://www.iledefrance-mobilites.fr/en/titres-et-tarifs/detail/forfait-navigo-semaine'
    }else match=plain(html).match(source.pattern)
    const price=match&&Number(match[1].replace(',','.'))
    if(!price||price<=0||!Number.isFinite(price))throw Error('Official fare row unavailable')
    return {...data,p_price:price}
  }
  const sections=html.split(/(?=<h[23]\b)/i).map(plain).filter(s=>/terms and conditions/i.test(s)&&s.includes('Promo period'))
  if(!sections.length)throw Error('Official promotion terms unavailable')
  const stamp=now.toISOString()
  for(const section of sections){
    const dates=section.match(/Promo period\s+(\d{1,2} [A-Za-z]+ 20\d{2}) to (\d{1,2} [A-Za-z]+ 20\d{2}),?\s+(\d\d:\d\d) (CEST|CET)\b/i)
    if(!dates)continue
    const start=instant(dates[1],'00:00',dates[4]==='CEST'),end=instant(dates[2],dates[3],dates[4]==='CEST')
    if(stamp<start||stamp>=end)continue
    const match=section.match(/(\d{1,2})% off the regular price of all Interrail Global Passes/i)
    if(!match||!/Travel restrictions Our standard Pass Conditions of Use apply/i.test(section))throw Error('New campaign conditions require review')
    return {...data,p_currency:'EUR',p_promo:match[1]+'% off · Standard Global Pass',p_starts:start,p_ends:end,p_months:11}
  }
  return data
}
export async function collectPassOffers(record,fetchPage=fetch,now=new Date()){
  const results=await Promise.allSettled(passSources.map(async source=>{
    for(const url of [source.url,source.fallback].filter(Boolean)){
      let observation
      try{
        const response=await fetchPage(url,{signal:AbortSignal.timeout(10000)})
        if(!response.ok)throw Error('Source HTTP '+response.status)
        observation=passObservation({...source,url},await response.text(),now)
      }catch(error){if(url===source.url&&source.fallback)continue;throw error}
      await record(observation)
      return
    }
  }))
  return results.flatMap((r,i)=>r.status==='rejected'?[passSources[i].product]:[])
}

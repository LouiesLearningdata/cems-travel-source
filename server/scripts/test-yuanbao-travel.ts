/** Bounded live diagnostic for Ctrip results in SearchPro. Does not call Ctrip/Wendao directly. */
import { createHash, createHmac } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { config } from '../src/config.js';

type Mode = 0 | 1 | 2;
interface Probe { id: string; kind: 'flight' | 'hotel' | 'control'; query: string; mode: Mode; site?: string }
const scenarios: Omit<Probe, 'mode'>[] = [
  { id:'flight-cn', kind:'flight', query:'携程 2026年11月15日 上海到北京 单程机票 1位成人 经济舱 航班和价格' },
  { id:'flight-eu', kind:'flight', query:'携程 2026年11月15日 巴黎到罗马 单程机票 1位成人 经济舱 航班和价格' },
  { id:'hotel-cn', kind:'hotel', query:'携程 上海外滩酒店 2026年11月15日入住 11月17日退房 2位成人1间房 每晚价格' },
  { id:'hotel-eu', kind:'hotel', query:'携程 苏黎世中央火车站附近酒店 2026年11月15日入住 11月17日退房 2位成人1间房 价格' },
];
const probes: Probe[] = scenarios.flatMap(scenario => ([0, 1, 2] as const).map(mode => ({ ...scenario, id:scenario.id+'-m'+mode, mode })));
probes.push(
  { id:'flight-cn-site', kind:'flight', query:'上海到北京机票', mode:0, site:'ctrip.com' },
  { id:'flight-eu-site', kind:'flight', query:'Paris to Rome flights', mode:0, site:'trip.com' },
  { id:'hotel-cn-site', kind:'hotel', query:'上海外滩酒店', mode:0, site:'ctrip.com' },
  { id:'hotel-eu-site', kind:'hotel', query:'Zurich hotels', mode:0, site:'trip.com' },
  { id:'flight-short-vr', kind:'flight', query:'上海到北京机票', mode:1 },
  { id:'hotel-short-vr', kind:'hotel', query:'上海酒店预订', mode:1 },
  { id:'weather-vr-control', kind:'control', query:'北京天气', mode:1 },
);
const focused = process.argv.includes('--focused');
if (focused) probes.splice(0, probes.length,
  { id:'flight-mobile-site', kind:'flight', query:'上海到北京机票', mode:0, site:'m.ctrip.com' },
  { id:'flight-flights-site', kind:'flight', query:'巴黎 罗马 机票', mode:0, site:'flights.ctrip.com' },
  { id:'hotel-shanghai-site', kind:'hotel', query:'上海外滩英迪格酒店', mode:0, site:'hotels.ctrip.com' },
  { id:'hotel-zurich-site', kind:'hotel', query:'苏黎世酒店', mode:0, site:'hotels.ctrip.com' },
  { id:'flight-brand-vr', kind:'flight', query:'携程旅行机票', mode:1 },
  { id:'hotel-brand-vr', kind:'hotel', query:'携程旅行酒店', mode:1 },
  { id:'flight-tomorrow-vr', kind:'flight', query:'明天上海到北京的航班', mode:1 },
  { id:'hotel-tomorrow-vr', kind:'hotel', query:'明天入住上海酒店', mode:1 },
);
const realtime = process.argv.includes('--realtime');
if (realtime) probes.splice(0, probes.length,
  { id:'official-flight-example-vr', kind:'flight', query:'明天北京飞上海的航班', mode:1 },
  { id:'official-flight-example-mixed', kind:'flight', query:'明天北京飞上海的航班', mode:2 },
  { id:'airport-flight-mixed', kind:'flight', query:'明天北京首都到上海虹桥的航班', mode:2 },
  { id:'flight-status-mu-vr', kind:'flight', query:'MU5101航班动态', mode:1 },
  { id:'flight-status-mu-mixed', kind:'flight', query:'MU5101航班动态', mode:2 },
  { id:'flight-status-ca-vr', kind:'flight', query:'CA1564航班动态', mode:1 },
  { id:'flight-eu-exact-vr', kind:'flight', query:'2026年11月15日 巴黎戴高乐CDG 罗马菲乌米奇诺FCO AF1604 机票', mode:1 },
  { id:'hotel-exact-name-vr', kind:'hotel', query:'上海外滩英迪格酒店', mode:1 },
  { id:'hotel-tomorrow-city-vr', kind:'hotel', query:'明天上海酒店', mode:1 },
  { id:'hotel-zurich-exact-vr', kind:'hotel', query:'苏黎世施韦泽霍夫酒店价格', mode:1 },
  { id:'weather-live-control', kind:'control', query:'北京天气', mode:1 },
);
const host = 'wsa.tencentcloudapi.com', contentType = 'application/json; charset=utf-8';
const sha = (value:string) => createHash('sha256').update(value).digest('hex');
const hmac = (key:string|Buffer, value:string) => createHmac('sha256',key).update(value).digest();
function row(value:unknown):Record<string,unknown> { return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string,unknown> : {}; }
function signedHeaders(payload:string) {
  const timestamp = Math.floor(Date.now()/1000), date = new Date(timestamp*1000).toISOString().slice(0,10), scope = date+'/wsa/tc3_request';
  const canonical = ['POST','/','',`content-type:${contentType}\nhost:${host}\n`,'content-type;host',sha(payload)].join('\n');
  const toSign = ['TC3-HMAC-SHA256',timestamp,scope,sha(canonical)].join('\n');
  const key = hmac(hmac(hmac('TC3'+config.yuanbao.secretKey,date),'wsa'),'tc3_request');
  const signature = createHmac('sha256',key).update(toSign).digest('hex');
  return { 'Content-Type':contentType, 'X-TC-Action':'SearchPro', 'X-TC-Version':'2025-05-08', 'X-TC-Timestamp':String(timestamp), Authorization:`TC3-HMAC-SHA256 Credential=${config.yuanbao.secretId}/${scope}, SignedHeaders=content-type;host, Signature=${signature}`, ...(config.yuanbao.token ? {'X-TC-Token':config.yuanbao.token} : {}) };
}
function text(value:unknown):string { return typeof value === 'string' ? value.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim() : ''; }
function pageSummary(value:unknown) {
  let page:Record<string,unknown>;
  try { page = row(typeof value === 'string' ? JSON.parse(value) : value); } catch { return { parseError:true }; }
  let hostname = '';
  try { hostname = new URL(String(page.url || '')).hostname; } catch { /* Vertical cards may not carry normal web URLs. */ }
  return { keys:Object.keys(page), title:text(page.title), url:text(page.url), site:text(page.site), hostname, date:text(page.date),
    ctripDomain:/(^|\.)(?:ctrip\.com|trip\.com|c-ctrip\.com)$/.test(hostname),
    tongchengDomain:/(^|\.)(?:ly\.com|17u\.cn)$/.test(hostname),
    snippet:text(page.content || page.passage).slice(0,2400) };
}
if (!config.yuanbao.secretId || !config.yuanbao.secretKey) throw new Error('Yuanbao search credentials are not configured');
await mkdir('../outputs/yuanbao-search/ctrip', { recursive:true });
const results:unknown[] = [];
for (const probe of probes) {
  const started = Date.now();
  const payload = JSON.stringify({ Query:probe.query, Mode:probe.mode, Cnt:10, ...(probe.site ? {Site:probe.site} : {}) });
  try {
    const response = await fetch('https://'+host+'/', {method:'POST',headers:signedHeaders(payload),body:payload,redirect:'error',signal:AbortSignal.timeout(25000)});
    const body:unknown = await response.json(), data = row(row(body).Response), error = row(data.Error);
    if (error.Code) throw new Error('Tencent error '+String(error.Code)+'; requestId='+String(data.RequestId || ''));
    if (data.Version !== 'standard') throw new Error('Unexpected edition: '+String(data.Version));
    const pages = Array.isArray(data.Pages) ? data.Pages : [];
    const item = { ...probe, checkedAt:new Date().toISOString(), httpStatus:response.status, latencyMs:Date.now()-started,
      edition:data.Version, requestId:data.RequestId, responseKeys:Object.keys(data), pages:pages.map(pageSummary), rawResponse:body };
    results.push(item);
    console.log(JSON.stringify({id:probe.id,mode:probe.mode,edition:data.Version,count:pages.length,latencyMs:item.latencyMs,responseKeys:item.responseKeys,top:item.pages.slice(0,2).map(p=>({title:p.title,url:p.url,site:p.site,keys:p.keys,snippet:p.snippet?.slice(0,400)}))}));
  } catch (error) {
    results.push({...probe,error:error instanceof Error ? error.message : 'Request failed',latencyMs:Date.now()-started});
    console.log(JSON.stringify({id:probe.id,error:error instanceof Error ? error.message : 'Request failed'}));
    if (error instanceof Error && error.message.startsWith('Unexpected edition')) break;
  }
  const report = {checkedAt:new Date().toISOString(),requiredEdition:'standard',plannedRequests:probes.length,completedRequests:results.length,
    scope:'Only SearchPro; synthetic public queries; no direct Ctrip/Wendao calls, personal records, bookings or production changes.',results};
  let serialized = JSON.stringify(report,null,2)+'\n';
  for (const secret of Object.values(config.yuanbao)) if (secret.length > 8) serialized = serialized.split(secret).join('[REDACTED]');
  await writeFile('../outputs/yuanbao-search/ctrip/'+(realtime ? 'realtime-probes.json' : focused ? 'focused-probes.json' : 'probes.json'),serialized);
}

import {tourPlatform} from '../../shared/dayTours.js';
import {travelSourceLinks} from '../../shared/travelSearch.js';
/** Keep the selected reference, without turning research into a list of tours to buy. */
export function retainDayTourSources(reply:string,observations:{tool:string;ok:boolean;data?:unknown}[],locale:string|undefined,maxLength:number):string{
 const records=observations.filter(o=>o.tool==='search_day_tours'&&o.ok&&o.data&&typeof o.data==='object').map(o=>o.data as Record<string,unknown>);
 const candidates=records.flatMap(d=>Array.isArray(d.candidates)?d.candidates:[]).filter((v):v is Record<string,unknown>=>!!v&&typeof v==='object'&&typeof v.url==='string'&&!!tourPlatform(v.url));
 const suppliedLinks=travelSourceLinks(reply,100),allowed=new Set(candidates.map(c=>String(c.url)));let result=reply;
 for(const link of suppliedLinks){let host='';try{host=new URL(link).hostname}catch{continue}if(/(^|\.)(?:getyourguide|klook)\.com$/.test(host)&&!allowed.has(link))result=result.replaceAll(link,'#unverified-product');}
 const selected=candidates.find(c=>suppliedLinks.includes(String(c.url))),en=locale==='en-US',references:string[]=[];
 if(selected)references.push(`- [${String(selected.platform)} · ${String(selected.title).replace(/[\[\]\\]/g,'').slice(0,120)}](${String(selected.url)}) · ${typeof selected.durationMinutes==='number'?`${selected.durationMinutes} ${en?'min':'分钟'}`:en?'duration unknown':'全程时长待核实'}`);
 const seen=new Set<string>();for(const record of records){const independent=record.independent as {sources?:{title?:string;link?:string;operator?:boolean}[];access?:{evidenceUrls?:string[]}}|undefined;for(const source of independent?.sources||[]){if(!source.link||seen.has(source.link)||!source.operator||!independent?.access?.evidenceUrls?.includes(source.link))continue;seen.add(source.link);references.push(`- [${String(source.title||'Public transport').replace(/[\[\]\\]/g,'').slice(0,100)}](${source.link})`);if(seen.size>=2)break;}}
 if(!references.length)return result;
 const footer='\n\n'+(en?'Route and transport references (research only; not a booking recommendation):':'路线与交通依据（仅作研究参考，不代表建议报名）：')+'\n'+references.slice(0,3).join('\n')+'\n'+(en?'Retrieved: ':'检索时间：')+String(records.at(-1)?.fetchedAt||'');return result.slice(0,Math.max(0,maxLength-footer.length))+footer;
}

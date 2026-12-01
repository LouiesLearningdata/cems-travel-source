import type {AccessAssessment,IndependentSource} from '../../shared/dayTours.js';
const transportHosts=['straeto.is','bkk.hu','pid.cz','crtm.es','metromadrid.es','atm.it','wienmobil.at','sbb.ch','titsa.com','ratp.fr','iledefrance-mobilites.fr','bahn.de','bahn.com','sncf-connect.com','sncf-voyageurs.com','renfe.com','trenitalia.com','oebb.at','wienerlinien.at','tmb.cat','bvg.de','mvv-muenchen.de','vgn.de','ruter.no','entur.no','ns.nl','cp.pt','carris.pt'];
export function knownTransportOperator(link:string):boolean {try{const u=new URL(link);return u.protocol==='https:'&&!u.username&&!u.password&&transportHosts.some(host=>u.hostname===host||u.hostname.endsWith('.'+host))}catch{return false}}
/**
 * Local transport apps worth installing before arrival. The names only sharpen the search
 * query; what the app does and whether it is cheaper must still come from a cited source.
 */
const transitAppHints:[RegExp,string][]=[
 [/paris|versailles|île-de-france|ile-de-france|france|巴黎|凡尔赛|法国/i,'IDF Mobilités app Navigo'],
 [/tenerife|teide|masca|特内里费|泰德/i,'TITSA ten+ móvil app'],
 [/vienna|wien|austria|维也纳|奥地利/i,'WienMobil app Wiener Linien'],
 [/zurich|zürich|lucerne|interlaken|jungfrau|swiss|switzerland|苏黎世|瑞士|少女峰|卢塞恩/i,'SBB Mobile app'],
 [/berlin|munich|münchen|frankfurt|hamburg|cologne|köln|germany|德国|科隆|柏林|慕尼黑/i,'DB Navigator app Deutschlandticket'],
 [/barcelona|巴塞罗那/i,'TMB App T-mobilitat'],
 [/madrid|马德里/i,'Metro de Madrid app tarjeta transporte'],
 [/reykjavik|iceland|雷克雅未克|冰岛/i,'Klappið Strætó app'],
 [/oslo|norway|奥斯陆|挪威/i,'Ruter app Entur'],
 [/amsterdam|netherlands|阿姆斯特丹|荷兰/i,'NS app OVpay'],
 [/prague|praha|布拉格/i,'PID Lítačka app'],
 [/budapest|布达佩斯/i,'BudapestGO app'],
]
export function transitAppQuery(destination:string):string {
 // Short queries rank far better than long ones on this search.
 const hint=transitAppHints.find(([pattern])=>pattern.test(destination))?.[1]
 return (hint?`${hint} ${destination} app tickets`:`${destination} public transport app tickets`).trim().slice(0,200)
}
/** Operator hints narrow research; they never determine travel mode. */
export function transportResearchQuery(departure:string,destination:string):string {
 const text=departure+' '+destination;let operator='';
 if(/paris|versailles|巴黎|凡尔赛/i.test(text))operator='RATP Ile de France Mobilites';
 else if(/tenerife|teide|masca|特内里费|泰德/i.test(text))operator='TITSA';
 else if(/zurich|zürich|lucerne|interlaken|jungfrau|swiss|苏黎世|瑞士|少女峰|卢塞恩/i.test(text))operator='SBB';
 else if(/berlin|munich|münchen|frankfurt|hamburg|cologne|köln|koeln|germany|德国|科隆|柏林|慕尼黑/i.test(text))operator='Deutsche Bahn';
 return `${operator} ${departure} ${destination} public transport timetable return connections`.trim().slice(0,200);
}
/** A destination label or a tour advertisement cannot prove public transport access. */
export function groundedAccess(value:AccessAssessment|undefined,sources:IndependentSource[]):AccessAssessment {
 const known=new Set(sources.filter(s=>s.topic==='transport'&&knownTransportOperator(s.link)).map(s=>s.link));
 if(!value||!value.evidenceUrls.length||value.evidenceUrls.some(url=>!known.has(url)))return{access:'unknown',evidenceUrls:[],reason:'没有取得足以判断具体线路便利程度的公共交通依据。'};
 return value;
}
export function preferredTravelMode(access:AccessAssessment,hasTour:boolean):'independent'|'guided'|'undecided'{
 return access.access==='easy'?'independent':access.access==='difficult'&&hasTour?'guided':'undecided';
}
export const STRATEGY_RULES=`
旅行方式判断：平台团首先是路线设计参考，不是默认报名入口。先比较同一出发城市、同一景点、同一日期的自由行和一日团：公共交通直达/换乘次数、首末班与返程、最后一段接驳、有效游玩时间、预约或必须导览的限制。只有具体线路有依据才能判断，不能仅按国家、核心城区或海岛贴标签。
对价格敏感的交换生，比较每人总成本：往返交通+必需门票/缆车+预约费+最后一段接驳，与团费+未包含门票/餐食/集合接驳。统一币种、人数、出发地、日期和包含项；已买通票不重复计整张成本，优惠资格、年龄、证件、日期和覆盖范围必须核实，不把“学生”自动当成有折扣。看不到同口径价格时说明不能确认哪种便宜，不编造省多少钱。
交通方便且路线可自行实现时优先参考团的顺序设计自由行，单独买确有需要的门票；交通不便、返程受限、必要接驳缺失或导览有实际价值时再考虑一日团。可以是一趟旅行中大部分自由行、仅偏远的一天跟团。预算高也要尊重偏好和时间价值，不等于每个景点都报团。
只做一个主推荐：明确哪一天、去哪里、自由行还是跟团；跟团时只选一个真实产品并解释必要性。说明采用团设计的哪些路线思路、推荐方式的交通和预算理由，以及决定性待核实项。日期/预算已有时不要重复问；缺日期不能编造，缺报价可以给有条件的推荐。没有必要同时列多个团让用户自己选。
`;

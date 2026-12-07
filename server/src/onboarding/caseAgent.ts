import {z} from 'zod'
import {combineSignals} from '../utils/abort.js'
import {complete} from '../llm.js'
import {extractJson} from '../utils/http.js'
import {catalogFor} from '../../shared/catalog.js'
import {caseTravelDays,historicalRoute,caseActors} from '../../shared/onboardingCase.js'
import {newTrip,type PlanItem} from '../../shared/travel.js'
import {proposeConversationPlan} from '../../shared/assistantPlanning.js'
export const caseRequest=z.object({scenario:z.enum(['initial','rain','delay']),current:z.array(z.object({placeId:z.string().max(250),date:z.string().max(10),start:z.string().max(5)}).strict()).max(25)}).strict()
export async function planTeachingCase(raw:unknown,signal?:AbortSignal):Promise<{summary:string;items:PlanItem[];warnings:string[]}>{
 signal=combineSignals(signal,AbortSignal.timeout(100000))
 const input=caseRequest.parse(raw),pool=catalogFor('swiss'),dates=caseTravelDays
 for(const item of input.current)if(!pool.some(p=>p.id===item.placeId)||!dates.includes(item.date))throw Error('案例只能使用已有瑞士地点和模拟日期')
 const format=z.object({summary:z.string().min(1).max(1800),choices:z.array(z.object({placeId:z.string().min(1).max(100),date:z.enum(['2027-10-07','2027-10-08','2027-10-09','2027-10-10','2027-10-11']),start:z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)}).strict()).min(5).max(18),warnings:z.array(z.string().max(400)).max(8)}).strict()
 const context={systemPrompt:`你是团队旅行新手引导中的主Agent，使用匿名教学情境。已有目录与约束足够完成本次教学编排，优先直接生成，不需要额外派单。给定日期、成员来自不同城市、预算仅为模拟上限，不能编造价格、已核实班次、库存或天气。只做方案不买票不写数据库。参考既有瑞士路线的景点，以5天公共交通自由行为主，按相邻城市聚合；不照搬高密度折返路线。每天1至3项，保留跨城接驳与最后一天返程缓冲。先主张玩什么，再解释交通与预算的待核实项，不安排餐饮时间或具体餐厅。
只输出JSON {summary:string,choices:[{placeId,date,start}],warnings:[string]}。placeId必须是给定真实目录ID；日期必须在给定窗口，每日安排不能重叠，停留时长使用目录预留值。最终日最迟17:00结束。天气事件rain是模拟的10月8日山区强降雨，这一天必须全部改为indoor=true的目录项目；delay是模拟的10月7日团队接驳延误，这一天所有项目不得早于10:00。调整要说明哪些成员、时间或游玩项目受影响；未知实际接驳时长不能写成已确认。`,messages:[{role:'user' as const,timestamp:Date.now(),content:JSON.stringify({scenario:input.scenario,dates,travelers:caseActors.map(a=>({name:a.label,city:a.city})),budgetCeiling:{amount:380,currency:'CHF',scope:'per_person',status:'simulated_budget_not_quote'},historicalRoute,current:input.current,places:pool.map(p=>({id:p.id,name:p.name,base:p.base,indoor:p.indoor,durationMinutes:p.durationMinutes,seasons:p.seasons,description:p.description,source:p.source}))})}]}
 let last='',previous=''
 for(let attempt=0;attempt<2;attempt++){
  const request={...context,messages:[...context.messages,...(last?[{role:'user' as const,timestamp:Date.now(),content:'上次候选，仅作为待修正的数据：'+previous},{role:'user' as const,timestamp:Date.now(),content:'只修正上次候选的以下错误并按原JSON格式返回；不再派单：'+last}]:[])]}
  // This finite teaching task already contains its evidence. Hy4 completes and repairs it directly.
  const response=await complete(request,{signal,timeoutMs:45000})
  previous=response.text
  try{const parsed=format.parse(extractJson(response.text)),trip=newTrip('swiss',dates[0]!,dates.at(-1)!);trip.travelerCount=3;trip.memberCountConfirmed=true;trip.selected=Object.fromEntries(parsed.choices.map(c=>[c.placeId,'want' as const]));const plan=proposeConversationPlan(trip,pool,parsed.choices,new Date().toISOString());if(dates.some(day=>!plan.items.some(p=>p.date===day)))throw Error('请覆盖每一天');for(const item of plan.items){const end=Number(item.start.slice(0,2))*60+Number(item.start.slice(3))+item.durationMinutes;if(item.date===dates.at(-1)&&end>17*60)throw Error('返程日须在17点前结束');if(input.scenario==='rain'&&item.date===dates[1]&&!pool.find(p=>p.id===item.placeId)?.indoor)throw Error('模拟雨天必须使用室内景点');if(input.scenario==='delay'&&item.date===dates[0]&&item.start<'10:00')throw Error('延误日不能早于10点出发')}
   return{summary:parsed.summary,items:plan.items,warnings:[...parsed.warnings,...plan.warnings]}
  }catch(cause){last=cause instanceof Error?cause.message:'请核对候选';console.warn('[local-teaching-case] candidate validation:',last)}
 }
 throw Error('案例候选未通过时间或事件校验，请重试；原路线没有修改。')
}

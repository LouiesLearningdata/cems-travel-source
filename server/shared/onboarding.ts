import {z} from 'zod'
const place=z.object({source:z.literal('google_places'),placeId:z.string().min(1).max(250),name:z.string().min(1).max(200),query:z.string().min(1).max(500),latitude:z.number().min(-90).max(90),longitude:z.number().min(-180).max(180),resolvedAt:z.string().datetime()}).strict()
const text=(max=160)=>z.string().max(max)
const month=text(7).refine(v=>!v||/^\d{4}-(0[1-9]|1[0-2])$/.test(v),'请核对交换月份')
const date=text(10).refine(v=>!v||/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T12:00:00Z'))&&new Date(v+'T12:00:00Z').toISOString().slice(0,10)===v,'请核对日期')
export const onboardingInterests=[{id:'nature',zh:'自然与湖山',en:'Nature & lakes'},{id:'culture',zh:'艺术与博物馆',en:'Art & museums'},{id:'cities',zh:'城市与建筑',en:'Cities & architecture'},{id:'events',zh:'节庆与演出',en:'Festivals & events'},{id:'snow',zh:'雪山与滑雪',en:'Mountains & skiing'},{id:'coast',zh:'海岸与海岛',en:'Coasts & islands'}] as const
export const recommendationSchema=z.object({id:text(250),name:text(160),country:text(80),description:text(350),reason:text(350),place,sourceUrl:z.string().url().max(2000)}).strict()
export const onboardingProfileSchema=z.object({
 homeSchool:text(),hostSchool:text(),hostCity:text(120),hostCountryCode:text(2).refine(v=>!v||/^[A-Z]{2}$/.test(v)),timeZone:text(100).refine(v=>{if(!v)return true;try{new Intl.DateTimeFormat('en',{timeZone:v});return true}catch{return false}}),phase:z.enum(['unknown','future','arrived','choosing']),
 homePlace:place.nullable(),hostPlace:place.nullable(),cityPlace:place.nullable(),startMonth:month,endMonth:month,startDate:date,endDate:date,calendarStatus:z.enum(['unknown','available','waiting','irregular','no_courses']),busyNote:text(1000),calendarReviewed:z.boolean(),
 interests:z.array(z.enum(['nature','culture','cities','events','snow','coast'])).max(6),budgetScope:z.enum(['unknown','trip','semester']),budgetBand:z.enum(['unknown','economy','balanced','comfortable']),budgetAmountMinor:z.number().int().min(0).max(100000000).nullable(),reserveMinor:z.number().int().min(0).max(100000000),currency:z.enum(['EUR','CHF','GBP','CNY','USD']),transport:z.enum(['unknown','public','car','either']),pace:z.enum(['relaxed','balanced','active']),selectedPlaces:z.array(recommendationSchema).max(20)
}).strict()
export type OnboardingProfile=z.infer<typeof onboardingProfileSchema>
export type OnboardingRecommendation=z.infer<typeof recommendationSchema>
export interface OnboardingRecord{version:number;profile:OnboardingProfile;step:number;confirmedSteps:number[];completedAt:string|null;semesterId:string|null;communityGroupId:number|null}
export function blankOnboarding():OnboardingProfile{return{homeSchool:'',hostSchool:'',hostCity:'',hostCountryCode:'',timeZone:'',phase:'unknown',homePlace:null,hostPlace:null,cityPlace:null,startMonth:'',endMonth:'',startDate:'',endDate:'',calendarStatus:'unknown',busyNote:'',calendarReviewed:false,interests:[],budgetScope:'unknown',budgetBand:'unknown',budgetAmountMinor:null,reserveMinor:0,currency:'EUR',transport:'unknown',pace:'balanced',selectedPlaces:[]}}
export function parseOnboarding(value:unknown):OnboardingProfile{const p=onboardingProfileSchema.parse(value);if(p.startMonth&&p.endMonth&&p.startMonth>p.endMonth||p.startDate&&p.endDate&&p.startDate>p.endDate)throw Error('交换结束时间不能早于开始');if(p.reserveMinor&&(p.budgetScope!=='semester'||p.budgetAmountMinor===null||p.reserveMinor>p.budgetAmountMinor))throw Error('预留金须包含在已确认的学期预算中');return p}
export const onboardingPatchSchema=onboardingProfileSchema.omit({homePlace:true,hostPlace:true,cityPlace:true,selectedPlaces:true,calendarReviewed:true}).partial()
export const interpretationSchema=z.object({patch:onboardingPatchSchema,command:z.enum(['none','confirm','back','skip']),selectedOptionIds:z.array(z.string().max(250)).max(8),destinationQueries:z.array(z.string().max(160)).max(5).default([])}).strict()
export type OnboardingInterpretation=z.infer<typeof interpretationSchema>
export function checkOnboardingStep(p:OnboardingProfile,step:number):void{parseOnboarding(p);if(step===0&&(!p.homeSchool.trim()||p.phase!=='choosing'&&(!p.hostSchool.trim()||!p.hostCity.trim()||!p.hostCountryCode||!p.timeZone)))throw Error('请确认母校、交换学校和所在城市；尚未确定交换地可选择“还在选院校”')}
export function schoolKey(p:OnboardingProfile):string{return p.homePlace?.placeId||p.homeSchool.normalize('NFKC').toLocaleLowerCase().replace(/[\s\p{P}]/gu,'')}

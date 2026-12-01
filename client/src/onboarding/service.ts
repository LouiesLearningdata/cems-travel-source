import {locale} from '@/i18n'
import {isLoopbackHost} from '../../../server/shared/localTest'
import {parseOnboarding,type OnboardingRecord,type OnboardingProfile,type OnboardingInterpretation,type OnboardingRecommendation} from '../../../server/shared/onboarding'
import type {ExchangeBaseLocation} from '../../../server/shared/exchangeIdeas'
export const onboardingEnabled=Boolean(import.meta.env?.DEV&&import.meta.env?.VITE_LOCAL_PREVIEW==='true'&&isLoopbackHost(location.hostname))
const base=String(import.meta.env?.VITE_LOCAL_PREVIEW_DATA_URL||'')
export async function onboardingRequest<T>(path:string,body?:unknown,signal?:AbortSignal):Promise<T>{
 if(!onboardingEnabled||!/^http:\/\/127\.0\.0\.1:\d+$/.test(base))throw Error('首次引导当前仅在本地预览开放')
 const {sessionHeaders}=await import('@/utils/sessionHeaders');const headers=await sessionHeaders();signal?.throwIfAborted();const result=await fetch(base+'/onboarding'+path,{method:body===undefined?'GET':'POST',headers:{...headers,'Content-Type':'application/json'},...(body!==undefined?{body:JSON.stringify(body)}:{}),signal:signal?AbortSignal.any([signal,AbortSignal.timeout(110000)]):AbortSignal.timeout(110000)});const value=await result.json();if(!result.ok)throw Error(typeof value.message==='string'?value.message:'引导暂未完成，请重试');return value as T
}
export async function loadOnboarding(signal?:AbortSignal):Promise<OnboardingRecord>{const value=await onboardingRequest<OnboardingRecord>('',undefined,signal);parseOnboarding(value.profile);return value}
export const saveOnboarding=(profile:OnboardingProfile,step:number,version:number,confirm=true,signal?:AbortSignal)=>onboardingRequest<OnboardingRecord>('/save',{profile:parseOnboarding(profile),step,version,confirm},signal)
export const interpretOnboarding=(text:string,step:number,profile:OnboardingProfile,choices:{id:string;label:string}[],signal?:AbortSignal)=>onboardingRequest<OnboardingInterpretation>('/interpret',{text,step,profile,choices},signal)
export const recommendOnboarding=(profile:OnboardingProfile,signal?:AbortSignal)=>onboardingRequest<{items:OnboardingRecommendation[]}>('/recommend',{profile,locale:locale.value},signal)
export const loadSchoolCommunity=(signal?:AbortSignal)=>onboardingRequest<{id:number;name:string;members:number;joined:boolean}|null>('/community',undefined,signal)
export const lookupExchangeBase=(city:string,country:string,signal?:AbortSignal)=>onboardingRequest<ExchangeBaseLocation|null>('/exchange-location',{city,country},signal)
export const chooseSchoolCommunity=(action:'join'|'create',version:number,signal?:AbortSignal)=>onboardingRequest<OnboardingRecord>('/community',{action,version},signal)
export const finishOnboarding=(version:number,signal?:AbortSignal)=>onboardingRequest<OnboardingRecord>('/finish',{version},signal)
export function onboardingContext(p:OnboardingProfile){return{homeUniversity:p.homeSchool,exchangeUniversity:p.hostSchool,exchangeCity:p.hostCity,exchangePhase:p.phase,exchangePeriod:{startMonth:p.startMonth,endMonth:p.endMonth,startDate:p.startDate,endDate:p.endDate,precision:p.startDate&&p.endDate?'day':p.startMonth||p.endMonth?'month':'unknown'},timetableStatus:p.calendarStatus,calendarReviewed:p.calendarReviewed,travelBudget:{scope:p.budgetScope,band:p.budgetBand,amount:p.budgetAmountMinor===null?null:p.budgetAmountMinor/100,currency:p.currency,reserve:p.reserveMinor/100},transport:p.transport}}

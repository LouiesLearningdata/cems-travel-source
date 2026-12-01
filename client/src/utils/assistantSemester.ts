import {shallowRef} from 'vue'
import type {SemesterProfile,SemesterRecord} from '../../../server/shared/semester'
export interface AssistantSemesterState {uid:string;id:string;saved:SemesterRecord|null;draft:SemesterProfile;dirty:boolean;loading:boolean;wishId?:string;onboarding?:Record<string,unknown>}
const active=shallowRef<(()=>AssistantSemesterState)|undefined>()
export function registerAssistantSemester(read:()=>AssistantSemesterState):()=>void {active.value=read;return()=>{if(active.value===read)active.value=undefined}}
export function assistantSemester(uid:string):AssistantSemesterState|undefined {const state=active.value?.();return state?.uid===uid?state:undefined}

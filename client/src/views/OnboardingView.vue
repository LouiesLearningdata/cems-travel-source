<script setup lang="ts">
import {computed,ref,watch,onMounted,onBeforeUnmount,nextTick} from 'vue'
import {useRouter,useRoute} from 'vue-router'
import {useAuthStore} from '@/stores/auth'
import {t,locale} from '@/i18n'
import TravelIcon from '@/components/common/TravelIcon.vue'
import SemesterMap,{type SemesterMapPoint} from '@/semester/SemesterMap.vue'
import CalendarImport from '@/onboarding/CalendarImport.vue'
import ExchangeIdeas from '@/onboarding/ExchangeIdeas.vue'
import {useStartGuide} from '@/onboarding/startGuide'
import {searchPlace,type NearbyPoi} from '@/utils/places'
import {clone} from '../../../server/shared/travel'
import {exchangeCountryOptions} from '../../../server/shared/exchangeIdeas'
import {blankOnboarding,onboardingInterests,parseOnboarding,checkOnboardingStep,type OnboardingProfile,type OnboardingRecord,type OnboardingRecommendation} from '../../../server/shared/onboarding'
import {exchangeSchools,findExchangeSchool} from '../../../server/shared/exchangeSchools'
import {EUROPE_COUNTRY_CODES} from '../../../server/shared/coordination'
import {loadOnboarding,saveOnboarding,lookupExchangeBase,loadSchoolCommunity,chooseSchoolCommunity,finishOnboarding} from '@/onboarding/service'

const route=useRoute(),router=useRouter(),auth=useAuthStore(),startGuide=useStartGuide()
const record=ref<OnboardingRecord|null>(null),profile=ref<OnboardingProfile>(blankOnboarding()),step=ref(0),intro=ref(true),loaded=ref(false),busy=ref(false),error=ref(''),notice=ref(''),toast=ref('')
const recommendations=ref<OnboardingRecommendation[]>([]),community=ref<Awaited<ReturnType<typeof loadSchoolCommunity>>>(null),communityLoading=ref(false),communityIntent=ref('later')
const showImport=ref(false),calendarImported=ref(0),calendarBusy=ref(false),extraCity=ref(''),candidateTarget=ref<'home'|'host'|'city'|'wish'>('home'),candidates=ref<NearbyPoi[]>([]),locationBusy=ref(false),mapSelected=ref('')
const amountText=ref(''),reserveText=ref(''),launch=ref(false),firstTrip=ref(''),firstTripCity=ref(''),schoolMatch=ref(''),questionTitle=ref<HTMLElement|null>(null)
// Core steps first (school → places → style), then the first trip; timetable and travel group stay optional.
const order=[0,2,3,1,4] as const,optionalSteps=[1,4],coreSteps=[0,2,3] as const
/** Timetable and travel group are offered after the first itinerary; they open here and return to the trip. */
const returnTo=computed(()=>{const value=String(route.query.return||'');return value.startsWith('/')&&!value.startsWith('//')?value:''})
const nextAfter=(s:number)=>s===0?2:s===2?3:null
const position=computed(()=>coreSteps.indexOf(step.value as typeof coreSteps[number])+1)
let controller=new AbortController(),locationController:AbortController|undefined,toastTimer:ReturnType<typeof setTimeout>|undefined,initialUid='',restore=false
const key=()=>`cems:onboarding-draft:${auth.uid}`
const phases=[['future','即将开始','Starting soon'],['arrived','正在交换','On exchange now'],['finished','已结束','Finished']] as const
const calendars=[['available','已经拿到','I have it'],['waiting','还没拿到','Not yet'],['irregular','课程不固定','It varies'],['no_courses','本阶段没有课程','No classes this period']] as const
const firstName=computed(()=>auth.nickname.trim().split(/\s+/)[0]||'')
const setupRows=computed(()=>[
 {icon:'pin' as const,title:t('交换院校','Exchange school'),hint:t('每次旅行都从你的城市出发','So every trip starts from your city')},
 {icon:'train' as const,title:t('周末出行圈','Weekend radius'),hint:t('一趟火车或短途航班能到的地方','Places a train ride or short flight away')},
 {icon:'wallet' as const,title:t('旅行风格','Travel style'),hint:t('预算、节奏和出行方式','Budget, pace and how you get around')},
])
const titles=computed(()=>[t('你在哪里交换？','Where are you on exchange?'),t('想让 Sense 避开你的课吗？','Want Sense to plan around your classes?'),t('空闲的周末，你想去哪？','Where would you go for a free weekend?'),t('你喜欢怎么旅行？','How do you like to travel?'),t('想和同学组团出发吗？','Would you like to travel as a group?')])
const subtitles=computed(()=>{const city=profile.value.hostCity
 return[t('旅行从你的城市出发，日期配合你的学期。','Trips start from your city, and dates fit your semester.'),t('有了上课和考试时间，Sense 只在你有空的日子推荐出行。','With your classes and exams, Sense only suggests trips on days you are free.'),city?t('从 '+city+' 出发 · 车次按示例日期','From '+city+' · times use a sample date'):t('先保存交换城市','Save your exchange city first'),'',t('几位同学一起计划：各自确认课表，找出共同空档，再一起定路线。','A few classmates plan together: everyone confirms their timetable, the app finds shared free days, and you agree on a route.')][step.value]!})
const countryOptions=computed(()=>exchangeCountryOptions(locale.value,profile.value.hostCountryCode))
const timeZones:Record<string,string>={CH:'Europe/Zurich',DE:'Europe/Berlin',FR:'Europe/Paris',AT:'Europe/Vienna',ES:'Europe/Madrid',IT:'Europe/Rome',GB:'Europe/London',IE:'Europe/Dublin',PT:'Europe/Lisbon',NL:'Europe/Amsterdam',BE:'Europe/Brussels',DK:'Europe/Copenhagen',SE:'Europe/Stockholm',NO:'Europe/Oslo',FI:'Europe/Helsinki',IS:'Atlantic/Reykjavik',PL:'Europe/Warsaw',CZ:'Europe/Prague',HU:'Europe/Budapest',GR:'Europe/Athens',HR:'Europe/Zagreb',SI:'Europe/Ljubljana',HK:'Asia/Hong_Kong',CN:'Asia/Shanghai',SG:'Asia/Singapore',JP:'Asia/Tokyo'}
function countryChanged(){profile.value.timeZone=timeZones[profile.value.hostCountryCode]||'';profile.value.currency=profile.value.hostCountryCode==='CH'?'CHF':profile.value.hostCountryCode==='GB'?'GBP':'EUR';profile.value.cityPlace=null;profile.value.hostPlace=null;profile.value.calendarReviewed=false}
const countryName=(code:string)=>countryOptions.value.find(c=>c.code===code)?.name||code
/** Short zone name such as CET, falling back to the IANA id. */
function zoneLabel(zone:string){try{return new Intl.DateTimeFormat('en-GB',{timeZone:zone,timeZoneName:'short'}).formatToParts(new Date()).find(p=>p.type==='timeZoneName')?.value||zone}catch{return zone}}
const baseLine=computed(()=>{const p=profile.value;return p.hostCity&&p.hostCountryCode&&p.timeZone?[p.hostCity,countryName(p.hostCountryCode),zoneLabel(p.timeZone)].join(' · '):''})
const mapPoints=computed<SemesterMapPoint[]>(()=>{const p=profile.value,points:SemesterMapPoint[]=[];if(p.homePlace)points.push({id:'home',name:p.homeSchool,latitude:p.homePlace.latitude,longitude:p.homePlace.longitude,kind:'city'});if(p.hostPlace)points.push({id:'host',name:p.hostSchool,latitude:p.hostPlace.latitude,longitude:p.hostPlace.longitude,kind:'school'});else if(p.cityPlace)points.push({id:'city',name:p.hostCity,latitude:p.cityPlace.latitude,longitude:p.cityPlace.longitude,kind:'school'});return points})
function valid(){controller.signal.throwIfAborted();if(auth.uid!==initialUid)throw Error(t('账号已变化，请重新进入','Account changed. Reopen this page.'))}
function draftChanged(){if(!loaded.value||restore)return;try{localStorage.setItem(key(),JSON.stringify({basedOnVersion:record.value?.version||0,profile:profile.value,step:step.value,launch:launch.value,intro:intro.value,amountText:amountText.value,reserveText:reserveText.value}))}catch{notice.value=t('浏览器暂不能保留未确认草稿，请确认保存后离开。','Confirm and save before leaving; browser draft storage is unavailable.')}}
watch([profile,step,launch,intro,amountText,reserveText],draftChanged,{deep:true})
function money(text:string){if(!text.trim())return null;if(!/^\d+(\.\d{1,2})?$/.test(text.trim()))throw Error(t('金额最多两位小数','Use up to two decimal places'));return Math.round(Number(text)*100)}
function currentProfile(){const p=clone(profile.value);p.budgetAmountMinor=money(amountText.value);p.reserveMinor=p.budgetScope==='semester'?(money(reserveText.value)||0):0;return parseOnboarding(p)}
function showToast(text:string){toast.value=text;clearTimeout(toastTimer);toastTimer=setTimeout(()=>{toast.value=''},4000)}
function toggleInterest(id:OnboardingProfile['interests'][number]){const p=profile.value;p.interests=p.interests.includes(id)?p.interests.filter(i=>i!==id):[...p.interests,id]}
function togglePlace(place:OnboardingRecommendation){
 const items=profile.value.selectedPlaces
 if(items.some(item=>item.id===place.id)){profile.value.selectedPlaces=items.filter(item=>item.id!==place.id);return}
 if(items.length>=20){notice.value=t('心愿清单已满。先移除一个城市，就能继续添加。','Your wish list is full. Remove a city before adding another.');return}
 profile.value.selectedPlaces=[...items,place];showToast(t(place.name+' 已加入心愿','Saved '+place.name))
}
async function enterStep(){if(step.value===4){communityLoading.value=true;try{community.value=await loadSchoolCommunity(controller.signal);valid()}catch(cause){if(!controller.signal.aborted)error.value=cause instanceof Error?cause.message:t('旅行团暂未读取','Could not load travel groups.')}finally{communityLoading.value=false}}}
/** Why the primary action is not available yet, shown next to it. */
const blocker=computed(()=>{if(step.value!==0)return'';const p=profile.value;if(p.phase==='unknown')return t('先选择交换状态','Choose your exchange status');if(!p.hostSchool.trim())return t('选择交换院校','Choose your exchange university');if(!p.homeSchool.trim())return t('选择母校','Choose your home university');return''})
async function focusQuestion(){await nextTick();questionTitle.value?.focus({preventScroll:true});window.scrollTo({top:0,behavior:'auto'})}
async function confirm(skip=false){
 if(busy.value||calendarBusy.value)return
 busy.value=true;error.value='';notice.value=''
 try{
  const finishedStep=step.value,p=currentProfile()
  if(!skip&&finishedStep===0&&blocker.value)throw Error(blocker.value)
  if(!skip&&finishedStep===0&&(!p.hostCity.trim()||!p.hostCountryCode))throw Error(t('请选择交换院校；不在列表里的学校，填写城市和国家即可。','Choose your exchange university. If it is not in the list, add its city and country.'))
  if(!skip&&finishedStep===0){
   const saved=record.value?.profile
   const changed=!saved||p.hostCity!==saved.hostCity||p.hostCountryCode!==saved.hostCountryCode
   if(changed||!p.cityPlace||!p.timeZone){
    const found=await lookupExchangeBase(p.hostCity,p.hostCountryCode,controller.signal).catch(()=>null)
    valid()
    if(found){
     p.cityPlace={...found.place,name:p.hostCity}
     if(found.timeZone&&(!p.timeZone||changed&&p.timeZone===saved?.timeZone))p.timeZone=found.timeZone
    }
   }
  }
  if(!skip)checkOnboardingStep(p,finishedStep)
  const value=await saveOnboarding(p,finishedStep,record.value?.version||0,!skip,controller.signal)
  valid();record.value=value;profile.value=clone(value.profile)
  try{localStorage.removeItem(key())}catch{}
  // Saving a step clears completedAt on the server; finish again so the router does not send the user back here.
  if(returnTo.value&&optionalSteps.includes(finishedStep)){if(!value.completedAt){record.value=await finishOnboarding(value.version,controller.signal);valid()}await router.push(returnTo.value);return}
  const next=nextAfter(finishedStep)
  if(next===null){launch.value=true;pickDefaultTrip()}else step.value=next
  await focusQuestion()
  await enterStep()
 }catch(cause){
  if(!controller.signal.aborted)error.value=cause instanceof Error?cause.message:t('保存未完成，请重试','Could not save. Try again.')
 }finally{busy.value=false}
}
function back(){if(busy.value||calendarBusy.value)return;error.value='';notice.value=''
 if(launch.value){launch.value=false;step.value=3;void focusQuestion();return}
 if(returnTo.value&&optionalSteps.includes(step.value)){void router.push(returnTo.value);return}
 if(optionalSteps.includes(step.value)&&record.value?.confirmedSteps.includes(3)){launch.value=true;return}
 const p=order.indexOf(step.value as typeof order[number]);if(p>0){step.value=order[p-1]!;void focusQuestion();void enterStep()}else intro.value=true}
const styleTransport=computed(()=>[{value:'public' as const,icon:'train' as const,label:t('火车和巴士','Trains and buses'),hint:t('大多数交换生的选择，Sense 先找直达车。','What most exchange students use. Sense checks direct trains first.')},{value:'car' as const,icon:'compass' as const,label:t('可以自驾','I can drive'),hint:t('也会考虑开车更方便的地方。','Also considers places that are easier by car.')},{value:'either' as const,icon:'globe' as const,label:t('都可以','Either'),hint:t('每次按更快或更划算的方式来选。','Picks whatever is faster or cheaper each time.')}])
const styleScope=computed(()=>[{value:'trip' as const,label:t('每次旅行','Per trip')},{value:'semester' as const,label:t('整个学期','Per semester')},{value:'unknown' as const,label:t('暂时不定','Decide later')}])
const styleBand=computed(()=>[{value:'economy' as const,label:t('省钱','Save'),hint:t('优先找便宜的车票、住宿和免费景点。','Cheaper tickets, stays and free sights first.')},{value:'balanced' as const,label:t('均衡','Balanced'),hint:t('价格和体验兼顾。','A balance of cost and experience.')},{value:'comfortable' as const,label:t('舒适','Comfort'),hint:t('优先直达和方便的住处，贵一点也可以。','Direct connections and convenient stays, even if they cost more.')}])
const stylePace=computed(()=>[{value:'relaxed' as const,label:t('轻松','Relaxed'),hint:t('每天最多 2 个地方，留时间闲逛。','Up to 2 stops a day, with time to wander.')},{value:'balanced' as const,label:t('均衡','Balanced'),hint:t('每天 3 个左右，留时间喝杯咖啡。','About 3 stops a day, with time for a long coffee.')},{value:'active' as const,label:t('紧凑','Packed'),hint:t('每天最多 4 个地方，出发早、走得多。','Up to 4 stops a day, earlier starts, longer days.')}])
const bandHint=computed(()=>styleBand.value.find(i=>i.value===profile.value.budgetBand)?.hint||t('选择花钱的方式。','Choose how you like to spend.'))
const paceHint=computed(()=>stylePace.value.find(i=>i.value===profile.value.pace)?.hint||'')
const currencySymbol=computed(()=>({EUR:'€',GBP:'£',CNY:'¥',USD:'$'} as Record<string,string>)[profile.value.currency]||'')
/** Travel style starts with common choices so the step can simply be confirmed. */
watch(step,value=>{if(value!==3||!loaded.value)return;const p=profile.value;if(p.transport==='unknown')p.transport='public';if(p.budgetScope==='unknown'&&p.budgetBand==='unknown'&&!amountText.value){p.budgetScope='trip';p.budgetBand='balanced'}},{immediate:true})
const tripOptions=computed(()=>profile.value.selectedPlaces.map(p=>({id:p.id,name:p.name,country:countryCode(p.country)})))
function countryCode(value:string){if(/^[A-Z]{2}$/.test(value))return value;const last=value.split(',').pop()!.trim().toLowerCase();for(const lang of ['en','zh-CN',locale.value]){const names=new Intl.DisplayNames([lang],{type:'region'});for(const code of [...EUROPE_COUNTRY_CODES,...countryOptions.value.map(c=>c.code)])if(names.of(code)?.toLowerCase()===last)return code}return ''}
function regionName(code:string){if(!code)return'';try{return new Intl.DisplayNames([locale.value],{type:'region'}).of(code)||code}catch{return code}}
function pickDefaultTrip(){if(!firstTrip.value||!tripOptions.value.some(o=>o.id===firstTrip.value))firstTrip.value=tripOptions.value[0]?.id||''}
const tripCity=computed(()=>firstTripCity.value.trim()||tripOptions.value.find(o=>o.id===firstTrip.value)?.name||'')
/** Hands the user to the AI trip setup: destination, dates and travellers, then sights and an Agent plan. */
async function planFirstTrip(){if(busy.value)return;busy.value=true;error.value='';try{
 if(!record.value?.completedAt){const completed=await finishOnboarding(record.value!.version,controller.signal);valid();record.value=completed}
 sessionStorage.removeItem('cems:onboarding-paused:'+auth.uid);startGuide.setFirstRun(true)
 const chosen=tripOptions.value.find(o=>o.id===firstTrip.value),typed=firstTripCity.value.trim(),p=profile.value,query:Record<string,string>={from:'onboarding'}
 if(p.hostCity)query.departure=[p.hostCity,p.hostCountryCode].filter(Boolean).join(', ')
 query.pace=p.pace
 if(p.budgetScope==='trip'&&p.budgetAmountMinor){query.budget=String(p.budgetAmountMinor/100);query.currency=p.currency}
 const likes=p.interests.map(id=>{const i=onboardingInterests.find(x=>x.id===id);return i?t(i.zh,i.en):''}).filter(Boolean)
 const needs=[likes.length?t('喜欢：','Interests: ')+likes.join(locale.value==='zh-CN'?'、':', '):'',p.transport==='public'?t('只坐公共交通','Public transport only'):p.transport==='car'?t('可以自驾','Can drive'):'',p.budgetBand==='economy'?t('尽量省钱','Keep costs low'):p.budgetBand==='comfortable'?t('舒适优先','Comfort first'):''].filter(Boolean).join(locale.value==='zh-CN'?'；':'; ')
 if(needs)query.needs=needs
 if(typed)query.q=t('我想去 ','I want to go to ')+typed
 else if(chosen?.country&&EUROPE_COUNTRY_CODES.has(chosen.country)){query.city=chosen.name;query.country=chosen.country}
 else if(chosen)query.q=t('我想去 ','I want to go to ')+chosen.name
 if(typeof route.query.welcome==='string')query.welcome=route.query.welcome
 await router.push({path:'/travel/new',query})
}catch(cause){if(!controller.signal.aborted)error.value=cause instanceof Error?cause.message:t('暂未完成，请重试','Could not continue. Try again.')}finally{busy.value=false}}
/** Skip the setup and go straight to planning one trip. Setup stays available from the home page. */
async function skipToTrip(){draftChanged();startGuide.setFirstRun(true);sessionStorage.setItem('cems:onboarding-paused:'+auth.uid,'true');const p=profile.value;await router.push({path:'/travel/new',query:{from:'onboarding-skip',welcome:route.query.welcome,...(p.hostCity?{departure:[p.hostCity,p.hostCountryCode].filter(Boolean).join(', ')}:{})}})}
type School=typeof exchangeSchools[number]
const schoolLabel=(school:School)=>(locale.value==='zh-CN'?school.zh:school.name)+' · '+school.city
const regionOf=(school:School)=>school.timeZone.startsWith('Europe/')?'europe':school.timeZone.startsWith('Asia/')||school.timeZone.startsWith('Australia/')?'asia':'other'
const schoolGroups=computed(()=>([['europe','欧洲','Europe'],['asia','亚洲与大洋洲','Asia & Oceania'],['other','美洲与非洲','Americas & Africa']] as const).map(([id,zh,en])=>({label:t(zh,en),schools:exchangeSchools.filter(s=>regionOf(s)===id).sort((a,b)=>schoolLabel(a).localeCompare(schoolLabel(b)))})))
/** "other" stays open once chosen, even before a name is typed. */
const hostOther=ref(false),homeOther=ref(false)
const hostChoice=computed(()=>findExchangeSchool(profile.value.hostSchool)?.id||(hostOther.value||profile.value.hostSchool?'other':''))
const homeChoice=computed(()=>findExchangeSchool(profile.value.homeSchool)?.id||(homeOther.value||profile.value.homeSchool?'other':''))
const schoolName=(name:string)=>{const school=findExchangeSchool(name);return school?(locale.value==='zh-CN'?school.zh:school.name):name}
function pickHost(id:string){const school=exchangeSchools.find(s=>s.id===id);hostOther.value=id==='other';if(school)profile.value.hostSchool=school.name;else if(id==='other'||!id){profile.value.hostSchool='';profile.value.hostCity='';profile.value.hostCountryCode='';profile.value.timeZone='';profile.value.cityPlace=null;schoolMatch.value=''}}
function pickHome(id:string){const school=exchangeSchools.find(s=>s.id===id);homeOther.value=id==='other';profile.value.homePlace=null;profile.value.homeSchool=school?school.name:''}
/** Picking a known exchange university fills its city, country and time zone, then places the city on the map. */
async function matchSchool(){const school=findExchangeSchool(profile.value.hostSchool);if(!school){schoolMatch.value='';return}const p=profile.value;if(p.hostCity===school.city&&p.hostCountryCode===school.countryCode&&p.timeZone===school.timeZone){schoolMatch.value=school.id;return}
 p.hostSchool=school.name;p.hostCity=school.city;p.hostCountryCode=school.countryCode;p.timeZone=school.timeZone;p.currency=school.countryCode==='CH'?'CHF':school.countryCode==='GB'?'GBP':'EUR';p.hostPlace=null;p.cityPlace=null;p.calendarReviewed=false;schoolMatch.value=school.id
 const found=await lookupExchangeBase(school.city,school.countryCode,controller.signal).catch(()=>null);if(found&&profile.value.hostCity===school.city)profile.value.cityPlace={...found.place,name:school.city}}
watch(()=>profile.value.hostSchool,()=>{if(loaded.value&&!restore)void matchSchool()})
async function pause(){draftChanged();sessionStorage.setItem('cems:onboarding-paused:'+auth.uid,'true');await router.push('/home')}
async function locate(target:'home'|'host'|'city'|'wish'){locationController?.abort();locationController=new AbortController();const signal=locationController.signal;candidateTarget.value=target;candidates.value=[];locationBusy.value=true;error.value='';const query=queryFor(target);if(!query.trim()){locationBusy.value=false;return}try{const result=await searchPlace({text:query,limit:5},signal);valid();if(signal.aborted||query!==queryFor(target))return;candidates.value=result.source==='google'?result.items:[];if(!candidates.value.length)notice.value=t('没有找到匹配位置，可修改名称再试。','No location found. Try another name.')}catch{if(!signal.aborted)error.value=t('地点查询未完成，请重试。','Location search did not finish. Try again.')}finally{if(!signal.aborted)locationBusy.value=false}}
/** A school found on the map: take its city and country from the address so the time zone can be matched. */
function fillFromAddress(address:string){const parts=address.split(',').map(x=>x.trim()).filter(Boolean);if(parts.length<2)return;const code=countryCode(parts.at(-1)!);if(!code)return;const city=parts.at(-2)!.replace(/\b[A-Z]{0,2}-?\d[\d\s-]*\b/g,'').trim();const p=profile.value;p.hostCountryCode=code;if(city)p.hostCity=city;p.timeZone=timeZones[code]||'';p.cityPlace=null}
function queryFor(target:'home'|'host'|'city'|'wish'){const p=profile.value;return target==='home'?p.homeSchool:target==='host'?[p.hostSchool,p.hostCity,p.hostCountryCode].filter(Boolean).join(', '):target==='city'?[p.hostCity,p.hostCountryCode].filter(Boolean).join(', '):extraCity.value}
function chooseLocation(p:NearbyPoi){const target=candidateTarget.value,name=target==='home'?profile.value.homeSchool:target==='host'?profile.value.hostSchool:target==='city'?profile.value.hostCity:extraCity.value,place={source:'google_places' as const,placeId:p.placeId,name:p.name,query:name,latitude:p.lat,longitude:p.lon,resolvedAt:new Date().toISOString()};if(target==='home'){profile.value.homeSchool=p.name;profile.value.homePlace=place}else if(target==='host'){profile.value.hostSchool=p.name;profile.value.hostPlace=place;fillFromAddress(p.address||'')}else if(target==='city'){profile.value.hostCity=p.name;profile.value.cityPlace=place}else{const rec:OnboardingRecommendation={id:'google:'+p.placeId,name:p.name,country:p.address||'',description:t('自己选择的旅行心愿','Your own travel wish'),reason:'',place,sourceUrl:'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(p.name)+'&query_place_id='+encodeURIComponent(p.placeId)};if(!profile.value.selectedPlaces.some(r=>r.id===rec.id))togglePlace(rec);extraCity.value=''}candidates.value=[];mapSelected.value=target}
watch(()=>[profile.value.homeSchool,profile.value.hostSchool,profile.value.hostCity,profile.value.hostCountryCode,extraCity.value],()=>{locationController?.abort();locationBusy.value=false;candidates.value=[];const p=profile.value;if(p.homePlace&&p.homePlace.name!==p.homeSchool)p.homePlace=null;if(p.hostPlace&&p.hostPlace.name!==p.hostSchool)p.hostPlace=null;if(p.cityPlace&&p.cityPlace.name!==p.hostCity)p.cityPlace=null})
async function joinCommunity(){if(busy.value||communityIntent.value==='later')return;busy.value=true;error.value='';try{record.value=await chooseSchoolCommunity(communityIntent.value==='join'?'join':'create',record.value!.version,controller.signal);valid();community.value=await loadSchoolCommunity(controller.signal);valid();notice.value=communityIntent.value==='create'?t('旅行团已发起。之后可以邀请同学。','Your travel group is ready. You can invite classmates later.'):t('已加入母校旅行团。','You have joined your university travel group.')}catch(cause){if(!controller.signal.aborted)error.value=cause instanceof Error?cause.message:t('操作未完成','Could not finish. Try again.')}finally{busy.value=false}}
const primaryLabel=computed(()=>{if(busy.value)return t('正在保存…','Saving…');if(optionalSteps.includes(step.value))return returnTo.value?t('保存并回到旅行','Save and back to my trip'):t('保存并继续','Save and continue');return[t('找周末去处','Find weekend ideas'),'',t('选择旅行风格','Choose my travel style'),t('开始第一趟旅行','Plan my first trip')][step.value]!})
onMounted(async()=>{initialUid=auth.uid;try{const value=await loadOnboarding(controller.signal);valid();record.value=value;profile.value=clone(value.profile);step.value=order.find(s=>!optionalSteps.includes(s)&&!value.confirmedSteps.includes(s))??3;launch.value=Boolean(value.completedAt||value.confirmedSteps.includes(3));if(launch.value)pickDefaultTrip();intro.value=value.version===0&&!route.query.start;amountText.value=value.profile.budgetAmountMinor===null?'':String(value.profile.budgetAmountMinor/100);reserveText.value=value.profile.reserveMinor?String(value.profile.reserveMinor/100):'';const raw=localStorage.getItem(key());if(raw){try{const draft=JSON.parse(raw);if(draft.basedOnVersion===value.version){restore=true;profile.value=parseOnboarding(draft.profile);step.value=Math.max(0,Math.min(4,Number(draft.step)||0));launch.value=Boolean(draft.launch)&&Boolean(value.confirmedSteps.includes(3)||value.completedAt);if(launch.value)pickDefaultTrip();intro.value=Boolean(draft.intro);amountText.value=String(draft.amountText||'');reserveText.value=String(draft.reserveText||'');restore=false}}catch{notice.value=t('已读取上次确认的信息。','Restored your last confirmed answers.')}}loaded.value=true;if(!intro.value)await enterStep()}catch(cause){error.value=cause instanceof Error?cause.message:t('引导暂未加载','Setup did not load. Try again.')}})
/** A link from a trip (?step=timetable|group&return=…) opens that optional step directly. */
watch(loaded,ready=>{const asked=({timetable:1,group:4} as Record<string,number>)[String(route.query.step||'')];if(ready&&asked!==undefined){intro.value=false;launch.value=false;step.value=asked;void enterStep()}})
watch(step,()=>{locationController?.abort();locationBusy.value=false;candidates.value=[];recommendations.value=[]},{flush:'sync'})
watch(()=>auth.uid,()=>{controller.abort();profile.value=blankOnboarding();record.value=null;candidates.value=[];recommendations.value=[]})
onBeforeUnmount(()=>{controller.abort();locationController?.abort();clearTimeout(toastTimer)})
function retryLoad(){window.location.reload()}
const heroPhoto=import.meta.env.BASE_URL+'brand/welcome-photos/swiss-first.jpg'
</script>

<template>
 <main class="onb" :class="{'has-dock':loaded}">
  <!-- Loading and load failure -->
  <section v-if="!loaded" class="onb-column" :aria-busy="!error">
   <div v-if="error" class="onb-alert" role="alert"><span>{{ error }}</span><button type="button" class="onb-link" @click="retryLoad">{{ t('重试','Try again') }}</button></div>
   <template v-else><p class="onb-sr" role="status">{{ t('正在打开你的设置…','Opening your setup…') }}</p><div class="onb-skeleton hero"/><div class="onb-skeleton card"/></template>
  </section>

  <!-- A · Welcome to setup -->
  <section v-else-if="intro" class="onb-column onb-intro" aria-labelledby="onb-intro-title">
   <div class="onb-topbar"><span/><button type="button" class="onb-quiet" @click="pause">{{ t('稍后继续','Continue later') }}</button></div>
   <div class="onb-hero">
    <img :src="heroPhoto" alt="" fetchpriority="high">
    <div><h1 id="onb-intro-title">{{ firstName?t('欢迎上车，'+firstName+'。','Welcome aboard, '+firstName+'.'):t('欢迎上车。','Welcome aboard.') }}</h1><p>{{ t('回答三个小问题，Sense 就能围绕你的交换生活来规划。','Three quick questions, then Sense plans around your exchange.') }}</p></div>
   </div>
   <section class="onb-pass" :aria-label="t('你的设置','Your setup')">
    <header><span>{{ t('你的设置','Your setup') }}</span><strong>{{ t('约 2 分钟','About 2 min') }}</strong></header>
    <ol><li v-for="(row,i) in setupRows" :key="row.title" :style="{'--i':i}"><span class="onb-pass-icon"><TravelIcon :name="row.icon" :size="18"/></span><div><strong>{{ row.title }}</strong><span>{{ row.hint }}</span></div><small v-if="i===0">01</small></li></ol>
   </section>
  </section>

  <!-- ★ · First trip -->
  <section v-else-if="launch" class="onb-column" aria-labelledby="onb-question">
   <div class="onb-topbar"><button type="button" class="onb-icon-button" :aria-label="t('返回','Back')" :disabled="busy" @click="back"><TravelIcon name="back" :size="20"/></button><button type="button" class="onb-quiet" @click="pause">{{ t('稍后继续','Continue later') }}</button></div>
   <span class="onb-saved-pill"><TravelIcon name="check" :size="14"/>{{ t('设置已保存','Setup saved') }}</span>
   <h1 id="onb-question" ref="questionTitle" tabindex="-1">{{ t('第一趟旅行去哪里？','Where should your first trip go?') }}</h1>
   <template v-if="tripOptions.length">
    <h2 class="onb-label">{{ t('来自你的心愿清单','From your wishlist') }}</h2>
    <div class="onb-radios" role="radiogroup" :aria-label="t('来自你的心愿清单','From your wishlist')">
     <button v-for="option in tripOptions" :key="option.id" type="button" role="radio" class="onb-radio" :aria-checked="!firstTripCity&&firstTrip===option.id" @click="firstTrip=option.id;firstTripCity=''">
      <span class="onb-radio-icon"><TravelIcon name="pin" :size="18"/></span><span class="onb-radio-copy"><strong>{{ option.name }}</strong><small v-if="option.country">{{ regionName(option.country) }}</small></span><span class="onb-dot" aria-hidden="true"/>
     </button>
    </div>
   </template>
   <h2 class="onb-label">{{ tripOptions.length?t('或者其他地方','Or anywhere else'):t('想去的城市','City you’d like to visit') }}</h2>
   <label class="onb-search"><TravelIcon name="search" :size="18"/><input v-model.trim="firstTripCity" maxlength="100" :aria-label="t('搜索城市','Search a city')" :placeholder="t('搜索城市，例如：维也纳','Search a city, e.g. Vienna')"></label>
   <p class="onb-note"><TravelIcon name="calendar" :size="18"/>{{ t('课表和旅行团可以等一等。第一份行程保存后，Sense 再问你。','Your timetable and travel group can wait. Sense asks after your first plan is saved.') }}</p>
  </section>

  <!-- B–D core steps, plus optional timetable and travel group -->
  <section v-else class="onb-column" aria-labelledby="onb-question">
   <div class="onb-topbar">
    <button type="button" class="onb-icon-button" :aria-label="t('返回','Back')" :disabled="busy||calendarBusy" @click="back"><TravelIcon name="back" :size="20"/></button>
    <div v-if="!optionalSteps.includes(step)" class="onb-progress" role="progressbar" :aria-valuenow="position" aria-valuemin="1" aria-valuemax="3" :aria-label="t('设置进度','Setup progress')"><span v-for="n in 3" :key="n" :class="{done:n<=position}"/><small>{{ t(position+' / 3',position+' of 3') }}</small></div>
    <span v-else class="onb-optional-tag">{{ t('可选','Optional') }}</span>
    <button type="button" class="onb-quiet" :disabled="busy||calendarBusy" @click="pause">{{ t('暂停','Pause') }}</button>
   </div>
   <h1 id="onb-question" ref="questionTitle" tabindex="-1">{{ titles[step] }}</h1>
   <p v-if="subtitles" class="onb-sub">{{ subtitles }}</p>

   <fieldset :disabled="busy" class="onb-fields">
    <!-- B · Exchange school -->
    <template v-if="step===0">
     <h2 class="onb-label">{{ t('交换状态','Exchange status') }}</h2>
     <div class="onb-chips"><button v-for="[value,zh,en] in phases" :key="value" type="button" class="onb-chip" :aria-pressed="profile.phase===value" @click="profile.phase=value">{{ t(zh,en) }}</button></div>
     <div class="onb-pick" :class="{filled:!!profile.hostSchool}">
      <label><span class="onb-pick-label">{{ t('交换院校','Exchange university') }}</span>
       <span class="onb-pick-value">{{ profile.hostSchool?schoolName(profile.hostSchool):t('选择 CEMS 院校','Choose a CEMS school') }}<TravelIcon :name="schoolMatch?'check':'chevron'" :size="18"/></span>
       <select :value="hostChoice" :aria-label="t('交换院校','Exchange university')" @change="pickHost(($event.target as HTMLSelectElement).value)"><option value="">{{ t('选择 CEMS 院校','Choose a CEMS school') }}</option><optgroup v-for="group in schoolGroups" :key="group.label" :label="group.label"><option v-for="school in group.schools" :key="school.id" :value="school.id">{{ schoolLabel(school) }}</option></optgroup><option value="other">{{ t('其他院校（在地图上查找）','Other school (search the map)') }}</option></select>
      </label>
      <template v-if="hostChoice==='other'">
       <div class="onb-input-row"><input v-model.trim="profile.hostSchool" maxlength="160" :placeholder="t('院校名称','School name')" :aria-label="t('其他交换院校','Other exchange school')"><button type="button" class="onb-small" :disabled="locationBusy||!profile.hostSchool" @click="locate('host')">{{ t('在地图上查找','Search the map') }}</button></div>
       <details class="onb-details" :open="Boolean(profile.hostSchool&&!profile.timeZone)"><summary>{{ t('城市、国家和时区','City, country and time zone') }} · {{ profile.timeZone||t('待匹配','Not matched yet') }}</summary>
        <label class="onb-field">{{ t('交换城市','Exchange city') }}<span class="onb-input-row"><input v-model.trim="profile.hostCity" maxlength="120"><button type="button" class="onb-small" :disabled="locationBusy||!profile.hostCity" @click="locate('city')">{{ t('定位','Locate') }}</button></span></label>
        <label class="onb-field">{{ t('国家','Country') }}<select v-model="profile.hostCountryCode" @change="countryChanged"><option value="">{{ t('选择国家','Choose a country') }}</option><option v-for="country in countryOptions" :key="country.code" :value="country.code">{{ country.name }}</option></select></label>
        <label class="onb-field">{{ t('时区','Time zone') }}<input v-model.trim="profile.timeZone" placeholder="Europe/Zurich" maxlength="100"></label>
       </details>
      </template>
      <p v-if="baseLine" :key="baseLine" class="onb-base" role="status"><TravelIcon name="pin" :size="15"/>{{ baseLine }}</p>
      <small v-if="schoolMatch" class="onb-pick-hint">{{ t('已按学校自动填写，点击可更改。','Filled in from your school. Tap to change.') }}</small>
     </div>
     <div class="onb-pick" :class="{filled:!!profile.homeSchool}">
      <label><span class="onb-pick-label">{{ t('母校 · 用来找同校旅伴','Home university · finds classmates') }}</span>
       <span class="onb-pick-value">{{ profile.homeSchool?schoolName(profile.homeSchool):t('选择 CEMS 院校','Choose a CEMS school') }}<TravelIcon name="chevron" :size="18"/></span>
       <select :value="homeChoice" :aria-label="t('母校','Home university')" @change="pickHome(($event.target as HTMLSelectElement).value)"><option value="">{{ t('选择 CEMS 院校','Choose a CEMS school') }}</option><optgroup v-for="group in schoolGroups" :key="group.label" :label="group.label"><option v-for="school in group.schools" :key="school.id" :value="school.id">{{ schoolLabel(school) }}</option></optgroup><option value="other">{{ t('其他院校','Other school') }}</option></select>
      </label>
      <div v-if="homeChoice==='other'" class="onb-input-row"><input v-model.trim="profile.homeSchool" maxlength="160" :placeholder="t('院校名称','School name')" :aria-label="t('其他母校','Other home university')"><button type="button" class="onb-small" :disabled="locationBusy||!profile.homeSchool" @click="locate('home')">{{ t('查找学校','Find school') }}</button></div>
     </div>
     <div v-if="mapPoints.length" class="onb-map"><SemesterMap :points="mapPoints" :selected-id="mapSelected" @select="mapSelected=$event"/></div>
    </template>

    <!-- Optional · Timetable -->
    <template v-if="step===1">
     <div class="onb-two"><label class="onb-field">{{ t('交换开始月份','Exchange starts') }}<input v-model="profile.startMonth" type="month"></label><label class="onb-field">{{ t('交换结束月份','Exchange ends') }}<input v-model="profile.endMonth" type="month"></label></div>
     <details class="onb-details"><summary>{{ t('我知道具体日期','I know the exact dates') }}</summary><div class="onb-two"><label class="onb-field">{{ t('开始日期','Start date') }}<input v-model="profile.startDate" type="date"></label><label class="onb-field">{{ t('结束日期','End date') }}<input v-model="profile.endDate" type="date"></label></div></details>
     <h2 class="onb-label">{{ t('课表目前是什么情况？','How is your timetable coming along?') }}</h2>
     <div class="onb-chips"><button v-for="[value,zh,en] in calendars" :key="value" type="button" class="onb-chip" :aria-pressed="profile.calendarStatus===value" @click="profile.calendarStatus=value">{{ t(zh,en) }}</button></div>
     <div v-if="profile.calendarStatus==='available'" class="onb-inline"><button type="button" class="onb-small" @click="showImport=!showImport">{{ t('现在导入课表','Import my timetable now') }}</button><span v-if="calendarImported" role="status">{{ t('已导入','Imported') }} {{ calendarImported }}</span></div>
     <CalendarImport v-if="showImport" :time-zone="profile.timeZone" @busy="calendarBusy=$event" @imported="calendarImported+=$event;profile.calendarReviewed=true;notice=''"/>
     <label class="onb-field">{{ t('也可以先说出上课或需要避开的时间','You can also describe classes or times to avoid') }}<textarea v-model="profile.busyNote" rows="3" maxlength="1000" :placeholder="t('例如：周二下午有课，十二月第一周准备考试。','For example: Classes on Tuesday afternoons; exams in early December.')"/></label>
     <label v-if="profile.busyNote||calendarImported" class="onb-check"><input v-model="profile.calendarReviewed" type="checkbox">{{ t('这些是我目前核对过的时间信息','I have reviewed this availability information') }}</label>
    </template>

    <!-- C · Places to go -->
    <template v-if="step===2">
     <div class="onb-chips scroll" role="group" :aria-label="t('兴趣','Interests')"><button v-for="interest in onboardingInterests" :key="interest.id" type="button" class="onb-chip small" :aria-pressed="profile.interests.includes(interest.id)" @click="toggleInterest(interest.id)">{{ t(interest.zh,interest.en) }}</button></div>
     <ExchangeIdeas compact timetable-later :base-name="profile.hostCity" :interests="profile.interests" :revision="record?.version||0" :selected-ids="profile.selectedPlaces.map(item=>item.id)" @edit="step=0" @ideas="recommendations=$event" @toggle="togglePlace"/>
     <label class="onb-field">{{ t('还有想去的城市？','Another city in mind?') }}<span class="onb-input-row"><input v-model.trim="extraCity" maxlength="160" :placeholder="t('城市或地区名称','A city or region name')"><button type="button" class="onb-small" :disabled="locationBusy||!extraCity" @click="locate('wish')">{{ t('查找并添加','Find and add') }}</button></span></label>
     <ul v-if="profile.selectedPlaces.length" class="onb-wishlist" :aria-label="t('心愿清单','Wishlist')"><li v-for="item in profile.selectedPlaces" :key="item.id">{{ item.name }}<button type="button" :aria-label="t('移除','Remove')+' '+item.name" @click="togglePlace(item)"><TravelIcon name="close" :size="14"/></button></li></ul>
    </template>

    <!-- D · Travel style -->
    <template v-if="step===3">
     <h2 class="onb-label">{{ t('出行方式','Getting around') }}</h2>
     <div class="onb-radios" role="radiogroup" :aria-label="t('出行方式','Getting around')">
      <button v-for="item in styleTransport" :key="item.value" type="button" role="radio" class="onb-radio" :aria-checked="profile.transport===item.value" @click="profile.transport=item.value"><span class="onb-radio-icon"><TravelIcon :name="item.icon" :size="18"/></span><span class="onb-radio-copy"><strong>{{ item.label }}</strong><small>{{ item.hint }}</small></span><span class="onb-dot" aria-hidden="true"/></button>
     </div>
     <h2 class="onb-label">{{ t('预算','Budget') }}</h2>
     <div class="onb-chips"><button v-for="item in styleScope" :key="item.value" type="button" class="onb-chip" :aria-pressed="profile.budgetScope===item.value" @click="profile.budgetScope=item.value;reserveText=''">{{ item.label }}</button></div>
     <div v-if="profile.budgetScope!=='unknown'" class="onb-amount">
      <label><span v-if="currencySymbol" class="onb-amount-symbol" aria-hidden="true">{{ currencySymbol }}</span><input v-model="amountText" inputmode="decimal" placeholder="150" :aria-label="profile.budgetScope==='semester'?t('学期旅行总预算','Semester travel total'):t('每人每次旅行预算','Budget per person per trip')"></label>
      <span>{{ profile.budgetScope==='semester'?t('整个学期','whole semester'):t('每人每次','per person') }}</span>
      <select v-model="profile.currency" :aria-label="t('币种','Currency')"><option v-for="c in ['EUR','CHF','GBP','CNY','USD']" :key="c">{{ c }}</option></select>
     </div>
     <label v-if="profile.budgetScope==='semester'&&amountText" class="onb-field">{{ t('其中预留不用于旅行的金额','Reserve included in this semester budget') }}<input v-model="reserveText" inputmode="decimal" placeholder="0"></label>
     <h2 class="onb-label">{{ t('花钱的方式','Spending') }}</h2>
     <div class="onb-segment" role="radiogroup" :aria-label="t('花钱的方式','Spending')"><button v-for="item in styleBand" :key="item.value" type="button" role="radio" :aria-checked="profile.budgetBand===item.value" @click="profile.budgetBand=item.value">{{ item.label }}</button></div>
     <p class="onb-hint" aria-live="polite">{{ bandHint }}</p>
     <h2 class="onb-label">{{ t('节奏','Pace') }}</h2>
     <div class="onb-segment" role="radiogroup" :aria-label="t('节奏','Pace')"><button v-for="item in stylePace" :key="item.value" type="button" role="radio" :aria-checked="profile.pace===item.value" @click="profile.pace=item.value">{{ item.label }}</button></div>
     <p class="onb-hint" aria-live="polite">{{ paceHint }}</p>
    </template>

    <!-- Optional · Travel group -->
    <template v-if="step===4">
     <p v-if="communityLoading" role="status" class="onb-hint">{{ t('正在查找母校旅行团…','Finding your university travel group…') }}</p>
     <article v-else class="onb-card">
      <TravelIcon name="users" :size="26"/>
      <template v-if="community"><h2>{{ community.name }}</h2><p>{{ community.members }} {{ t('位成员','members') }}</p><p v-if="community.joined" class="onb-ok">{{ t('你已加入','You have joined') }}</p><div v-else class="onb-chips"><button type="button" class="onb-chip" :aria-pressed="communityIntent==='join'" @click="communityIntent='join'">{{ t('我想加入','I’d like to join') }}</button><button type="button" class="onb-chip" :aria-pressed="communityIntent==='later'" @click="communityIntent='later'">{{ t('稍后再说','Later') }}</button></div><button v-if="!community.joined&&communityIntent==='join'" type="button" class="onb-small" @click="joinCommunity">{{ t('确认加入这个旅行团','Confirm joining this group') }}</button></template>
      <template v-else><h2>{{ t('母校旅行团，等你发起。','Start a travel group for your university.') }}</h2><p>{{ profile.homeSchool?t('目前还没有同校旅行团。','No travel group from your university yet.'):t('先确认母校，再找同校旅伴。','Confirm your home university to find fellow students.') }}</p><div class="onb-chips"><button type="button" class="onb-chip" :disabled="!record?.confirmedSteps.includes(0)" :aria-pressed="communityIntent==='create'" @click="communityIntent='create'">{{ t('我来发起','I’ll start one') }}</button><button type="button" class="onb-chip" :aria-pressed="communityIntent==='later'" @click="communityIntent='later'">{{ t('稍后再说','Later') }}</button></div><button v-if="communityIntent==='create'" type="button" class="onb-small" @click="joinCommunity">{{ t('确认发起母校旅行团','Confirm starting this group') }}</button></template>
     </article>
     <RouterLink class="onb-link" to="/onboarding/case">{{ t('看看团队如何找到共同时间、设计旅行','See how a group finds time and plans a trip') }} →</RouterLink>
    </template>
   </fieldset>

   <div v-if="locationBusy||candidates.length" class="onb-results"><p v-if="locationBusy" role="status">{{ t('正在查找位置…','Looking up the location…') }}</p><button v-for="poi in candidates" :key="poi.placeId" type="button" :disabled="busy" @click="chooseLocation(poi)"><strong>{{ poi.name }}</strong><span>{{ poi.address }}</span></button></div>
  </section>

  <p v-if="loaded&&notice" class="onb-column onb-notice" role="status">{{ notice }}</p>
  <p v-if="loaded&&error" class="onb-column onb-alert" role="alert">{{ error }}</p>

  <!-- Thumb-zone action bar -->
  <div v-if="loaded" class="onb-dock">
   <div class="onb-dock-inner">
    <Transition name="onb-toast"><p v-if="toast" class="onb-toast" role="status"><TravelIcon name="heart" :size="15"/>{{ toast }}</p></Transition>
    <template v-if="intro">
     <button type="button" class="onb-cta" @click="intro=false;focusQuestion()">{{ t('开始设置我的交换','Set up my exchange') }}<TravelIcon name="arrow" :size="18"/></button>
     <button type="button" class="onb-skip" @click="skipToTrip">{{ t('跳过设置 — 先快速做一次旅行','Skip setup — plan a quick trip') }}</button>
    </template>
    <template v-else-if="launch">
     <button type="button" class="onb-cta" :disabled="busy||!tripCity" @click="planFirstTrip">{{ busy?t('正在打开…','Opening…'):tripCity?t('和 Sense 规划'+tripCity,'Plan '+tripCity+' with Sense'):t('先选一个地方','Pick a place to start') }} <span v-if="tripCity&&!busy" aria-hidden="true">✨</span></button>
    </template>
    <template v-else>
     <p v-if="step===2" class="onb-count" :class="{muted:!profile.selectedPlaces.length}" aria-live="polite"><TravelIcon name="heart" :size="16"/>{{ profile.selectedPlaces.length?t('心愿清单里有 '+profile.selectedPlaces.length+' 个地方',profile.selectedPlaces.length===1?'1 place on your wishlist':profile.selectedPlaces.length+' places on your wishlist'):t('点 ♥ 收藏想去的地方','Tap ♥ to save places you like') }}</p>
     <p v-else-if="blocker" class="onb-count muted">{{ blocker }}</p>
     <button type="button" class="onb-cta" :disabled="busy||calendarBusy||!!blocker" @click="confirm()">{{ primaryLabel }}<TravelIcon v-if="!busy" name="arrow" :size="18"/></button>
     <button v-if="optionalSteps.includes(step)" type="button" class="onb-skip" :disabled="busy||calendarBusy" @click="confirm(true)">{{ t('先跳过','Skip for now') }}</button>
    </template>
   </div>
  </div>
 </main>
</template>

<style scoped>
.onb{--onb-radius:20px;color:var(--tt-ink);font-family:var(--tt-font-sans);margin:-8px auto 0;max-width:560px}
.onb.has-dock{padding-bottom:150px}
.onb-column{display:block}
.onb-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
.onb-topbar{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:44px;margin-bottom:var(--tt-space-md)}
.onb-quiet{border:0;background:none;color:var(--tt-text-secondary);font:600 14px var(--tt-font-sans);min-height:44px;padding:0 4px;cursor:pointer}
.onb-quiet:hover{color:var(--tt-ink)}
.onb-icon-button{display:grid;place-items:center;width:44px;height:44px;margin-left:-10px;border:0;border-radius:var(--tt-radius-full);background:none;color:var(--tt-ink);cursor:pointer}
.onb-icon-button:hover{background:var(--tt-surface-soft)}
.onb-progress{flex:1;display:flex;align-items:center;gap:4px;max-width:260px}
.onb-progress>span{flex:1;height:6px;border-radius:var(--tt-radius-full);background:var(--tt-border);overflow:hidden;position:relative}
.onb-progress>span::after{content:'';position:absolute;inset:0;background:var(--tt-primary);transform:scaleX(0);transform-origin:left;transition:transform var(--tt-transition)}
.onb-progress>span.done::after{transform:scaleX(1)}
.onb-progress small{margin-left:8px;font-size:13px;color:var(--tt-text-secondary);white-space:nowrap;font-variant-numeric:tabular-nums}
.onb-optional-tag{font-size:12px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--tt-info)}
.onb h1{color:var(--tt-ink);font-size:clamp(28px,7.4vw,34px);line-height:1.16;letter-spacing:-.02em;font-weight:750;margin:0 0 var(--tt-space-sm);outline:0;text-wrap:balance}
.onb-sub{font-size:15px;line-height:1.5;color:var(--tt-text-secondary);margin:0 0 var(--tt-space-lg)}
.onb h2{color:inherit}
.onb-fields{border:0;padding:0;margin:0;min-width:0}
.onb-fields>.onb-label:first-child{margin-top:0}
.onb-fields:disabled{opacity:.7}
.onb .onb-label{font-size:14px;font-weight:600;color:var(--tt-text-muted);margin:var(--tt-space-lg) 0 var(--tt-space-sm)}
/* Chips and segmented controls */
.onb-chips{display:flex;flex-wrap:wrap;gap:var(--tt-space-sm);margin:0 0 var(--tt-space-base)}
.onb-chips.scroll{flex-wrap:nowrap;overflow-x:auto;margin:0 -20px var(--tt-space-sm);padding:2px 20px 4px;scrollbar-width:none}
.onb-chip{min-height:44px;padding:0 14px;border:1px solid var(--tt-border);border-radius:var(--tt-radius-full);background:var(--tt-surface);color:var(--tt-ink);font:600 15px var(--tt-font-sans);white-space:nowrap;cursor:pointer;transition:background-color var(--tt-transition-fast),color var(--tt-transition-fast),border-color var(--tt-transition-fast),transform var(--tt-press-out)}
.onb-chip.small{min-height:38px;font-size:13px;padding:0 13px}
.onb-chip[aria-pressed=true]{background:var(--tt-ink);border-color:var(--tt-ink);color:var(--tt-bg)}
.onb-segment{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px;padding:4px;border-radius:var(--tt-radius-lg);background:var(--tt-surface-soft)}
.onb-segment button{min-height:40px;border:0;border-radius:var(--tt-radius-sm);background:none;color:var(--tt-text-secondary);font:600 15px var(--tt-font-sans);cursor:pointer;transition:background-color var(--tt-transition-fast),color var(--tt-transition-fast)}
.onb-segment button[aria-checked=true]{background:var(--tt-surface);color:var(--tt-ink);box-shadow:var(--tt-shadow-sm)}
.onb-hint{font-size:14px;line-height:1.5;color:var(--tt-text-secondary);margin:var(--tt-space-sm) 0 0}
/* Pick cards (school selects) */
.onb-pick{position:relative;margin:0 0 var(--tt-space-md);padding:14px 16px;border:1px solid var(--tt-border);border-radius:var(--tt-radius-xl);background:var(--tt-surface);transition:border-color var(--tt-transition-fast),box-shadow var(--tt-transition-fast)}
.onb-pick:focus-within{border-color:var(--tt-primary);box-shadow:0 0 0 1px var(--tt-primary)}
.onb-pick>label{position:relative;display:block;cursor:pointer}
.onb-pick-label{display:block;font-size:13px;color:var(--tt-text-muted);margin-bottom:4px}
.onb-pick-value{display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:17px;font-weight:700;line-height:1.35;color:var(--tt-ink)}
.onb-pick:not(.filled) .onb-pick-value{color:var(--tt-text-muted);font-weight:600}
.onb-pick-value svg{flex:none;color:var(--tt-text-muted)}
.onb-pick.filled .onb-pick-value svg{color:var(--tt-success)}
.onb-pick select{position:absolute;inset:0;width:100%;opacity:0;cursor:pointer;font-size:16px}
.onb-base{display:inline-flex;align-items:center;gap:6px;margin:12px 0 0;padding:7px 12px;border-radius:var(--tt-radius-full);background:var(--tt-info-bg);color:var(--tt-info);font-size:14px;font-weight:600;animation:onb-flash .9s ease-out 1}
.onb-pick-hint{display:block;margin-top:8px;font-size:13px;color:var(--tt-text-muted)}
.onb-map{height:150px;border-radius:var(--tt-radius-xl);overflow:hidden;border:1px solid var(--tt-border)}
.onb-map :deep(.semester-map),.onb-map :deep(.semester-map-canvas){min-height:150px;height:150px}
.onb-map :deep(.semester-map-legend){display:none}
/* Inputs */
.onb-field{display:block;font-size:14px;font-weight:600;color:var(--tt-text-secondary);margin:var(--tt-space-base) 0}
.onb-field input,.onb-field textarea,.onb-field select,.onb-input-row input{display:block;width:100%;min-height:48px;margin-top:6px;padding:10px 14px;border:1px solid var(--tt-border);border-radius:var(--tt-radius-lg);background:var(--tt-surface);color:var(--tt-ink);font:400 16px var(--tt-font-sans)}
.onb-field input:focus,.onb-field textarea:focus,.onb-field select:focus,.onb-input-row input:focus{outline:0;border-color:var(--tt-primary);box-shadow:0 0 0 1px var(--tt-primary)}
.onb-input-row{display:flex;gap:var(--tt-space-sm);align-items:flex-end;margin-top:10px}
.onb-input-row input{min-width:0;flex:1}
.onb-small{flex:none;min-height:44px;padding:0 14px;border:1px solid var(--tt-border);border-radius:var(--tt-radius-full);background:var(--tt-surface);color:var(--tt-ink);font:600 14px var(--tt-font-sans);cursor:pointer;transition:transform var(--tt-press-out)}
.onb-small:disabled{opacity:.5}
.onb-details{margin:10px 0 0;font-size:14px;color:var(--tt-text-secondary)}
.onb-details summary{min-height:44px;display:flex;align-items:center;cursor:pointer}
.onb-two{display:grid;grid-template-columns:1fr 1fr;gap:var(--tt-space-md)}
.onb-check{display:flex;gap:10px;align-items:flex-start;font-size:14px;line-height:1.5;color:var(--tt-text-secondary);margin:var(--tt-space-base) 0}
.onb-check input{width:20px;height:20px;accent-color:var(--tt-primary)}
.onb-inline{display:flex;align-items:center;gap:var(--tt-space-md);font-size:14px;margin-bottom:var(--tt-space-md)}
.onb-wishlist{display:flex;flex-wrap:wrap;gap:var(--tt-space-sm);margin:0;padding:0;list-style:none}
.onb-wishlist li{display:flex;align-items:center;gap:2px;padding-left:12px;border-radius:var(--tt-radius-full);background:var(--tt-primary-soft);color:var(--tt-primary-active);font-size:14px;font-weight:600}
.onb-wishlist button{display:grid;place-items:center;width:36px;height:36px;border:0;background:none;color:inherit;cursor:pointer}
/* Radio cards */
.onb-radios{display:grid;gap:var(--tt-space-md)}
.onb-radio{display:flex;align-items:center;gap:14px;width:100%;min-height:72px;padding:14px 16px;text-align:left;border:1px solid var(--tt-border);border-radius:var(--tt-radius-xl);background:var(--tt-surface);color:var(--tt-ink);font:inherit;cursor:pointer;transition:border-color var(--tt-transition-fast),background-color var(--tt-transition-fast),transform var(--tt-press-out)}
.onb-radio[aria-checked=true]{border:2px solid var(--tt-primary);padding:13px 15px;background:var(--tt-primary-soft)}
.onb-radio-icon{display:grid;place-items:center;flex:none;width:36px;height:36px;border-radius:var(--tt-radius-sm);background:var(--tt-surface-soft);color:var(--tt-ink)}
.onb-radio[aria-checked=true] .onb-radio-icon{background:var(--tt-surface)}
.onb-radio-copy{flex:1;min-width:0}
.onb-radio-copy strong{display:block;font-size:17px;line-height:1.3}
.onb-radio-copy small{display:block;margin-top:3px;font-size:14px;line-height:1.4;color:var(--tt-text-secondary)}
.onb-dot{flex:none;width:22px;height:22px;border-radius:50%;border:2px solid var(--tt-border);background:var(--tt-surface);transition:border-width var(--tt-transition-fast),border-color var(--tt-transition-fast)}
.onb-radio[aria-checked=true] .onb-dot{border:6px solid var(--tt-primary)}
/* Budget amount */
.onb-amount{display:flex;align-items:center;gap:10px;margin:var(--tt-space-sm) 0 0;padding:10px 16px;border:1px solid var(--tt-border);border-radius:var(--tt-radius-xl);background:var(--tt-surface)}
.onb-amount:focus-within{border-color:var(--tt-primary);box-shadow:0 0 0 1px var(--tt-primary)}
.onb-amount label{display:flex;align-items:baseline;gap:2px}
.onb-amount-symbol{font-size:22px;font-weight:750}
.onb-amount input{width:4.5ch;min-height:44px;border:0;background:none;padding:0;color:var(--tt-ink);font:750 26px var(--tt-font-sans);font-variant-numeric:tabular-nums;outline:0}
.onb-amount>span{flex:1;font-size:14px;color:var(--tt-text-secondary)}
.onb-amount select{min-height:40px;border:0;background:none;color:var(--tt-primary-active);font:700 15px var(--tt-font-sans);cursor:pointer}
/* A · Welcome */
.onb-hero{position:relative;height:250px;border-radius:24px;overflow:hidden;background:var(--tt-surface-soft);animation:onb-rise .24s ease-out both}
.onb-hero img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:center 40%}
.onb-hero::after{content:'';position:absolute;inset:0;background:var(--tt-photo-scrim)}
.onb-hero>div{position:absolute;left:20px;right:20px;bottom:18px;z-index:1;color:var(--tt-story-text)}
.onb-hero h1{color:inherit;font-size:clamp(30px,8.4vw,38px);margin:0 0 8px}
.onb-hero p{margin:0;font-size:15px;line-height:1.45}
.onb-pass{margin-top:var(--tt-space-base);padding:18px 20px 8px;border:1px solid var(--tt-border);border-radius:var(--onb-radius);background:var(--tt-surface);box-shadow:var(--tt-shadow-lg)}
.onb-pass header{display:flex;justify-content:space-between;align-items:center;padding-bottom:12px;border-bottom:2px dashed var(--tt-border)}
.onb-pass header span{font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--tt-text-muted)}
.onb-pass header strong{font-size:14px;color:var(--tt-primary-active)}
.onb-pass ol{list-style:none;margin:0;padding:0}
.onb-pass li{display:flex;align-items:center;gap:14px;padding:12px 0;animation:onb-rise .24s ease-out both;animation-delay:calc(var(--i) * 60ms + 120ms)}
.onb-pass-icon{display:grid;place-items:center;flex:none;width:36px;height:36px;border-radius:var(--tt-radius-sm);background:var(--tt-surface-soft)}
.onb-pass li>div{flex:1;min-width:0}
.onb-pass li strong{display:block;font-size:17px}
.onb-pass li div>span{display:block;font-size:14px;color:var(--tt-text-secondary)}
.onb-pass li small{font-size:13px;font-weight:600;color:var(--tt-text-muted);font-variant-numeric:tabular-nums}
/* E · First trip */
.onb-saved-pill{display:inline-flex;align-items:center;gap:6px;margin:0 0 var(--tt-space-base);padding:6px 12px;border-radius:var(--tt-radius-full);background:var(--tt-success-bg);color:var(--tt-success);font-size:14px;font-weight:700;transform:rotate(-3deg);animation:onb-stamp .24s ease-out both}
.onb-search{display:flex;align-items:center;gap:10px;min-height:52px;padding:0 16px;border:1px solid var(--tt-border);border-radius:var(--tt-radius-xl);background:var(--tt-surface);color:var(--tt-text-muted)}
.onb-search:focus-within{border-color:var(--tt-primary);box-shadow:0 0 0 1px var(--tt-primary)}
.onb-search input{flex:1;min-width:0;min-height:48px;border:0;background:none;color:var(--tt-ink);font:400 16px var(--tt-font-sans);outline:0}
.onb-note{display:flex;gap:10px;align-items:flex-start;margin:var(--tt-space-lg) 0 0;padding:14px 16px;border-radius:var(--tt-radius-xl);background:var(--tt-warning-bg);color:var(--tt-warning);font-size:14px;line-height:1.5}
.onb-note svg{flex:none;margin-top:1px}
/* Optional steps */
.onb-card{padding:18px;border:1px solid var(--tt-border);border-radius:var(--onb-radius);background:var(--tt-surface)}
.onb-card h2{font-size:19px;margin:10px 0 4px}
.onb-card p{font-size:14px;line-height:1.5;color:var(--tt-text-secondary);margin:0 0 var(--tt-space-md)}
.onb-ok{color:var(--tt-success)!important;font-weight:600}
.onb-link{display:inline-flex;align-items:center;min-height:44px;margin-top:var(--tt-space-sm);border:0;background:none;padding:0;color:var(--tt-primary-active);font:600 14px var(--tt-font-sans);text-decoration:none;cursor:pointer}
.onb-results{margin-top:var(--tt-space-base);font-size:14px}
.onb-results button{display:block;width:100%;margin:var(--tt-space-sm) 0;padding:12px 14px;text-align:left;border:1px solid var(--tt-border);border-radius:var(--tt-radius-lg);background:var(--tt-surface);color:var(--tt-ink);cursor:pointer}
.onb-results strong,.onb-results span{display:block;line-height:1.5}
.onb-results span{color:var(--tt-text-secondary);font-size:13px}
/* Status */
.onb-notice{margin:var(--tt-space-base) 0 0;font-size:14px;color:var(--tt-success)}
.onb-alert{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:var(--tt-space-base) 0 0;padding:12px 14px;border-radius:var(--tt-radius-lg);background:var(--tt-danger-bg);color:var(--tt-danger);font-size:14px;line-height:1.5}
.onb-skeleton{border-radius:var(--onb-radius);background:linear-gradient(90deg,var(--tt-surface-soft) 0%,var(--tt-surface) 50%,var(--tt-surface-soft) 100%);background-size:200% 100%;animation:onb-shimmer 1.2s linear infinite}
.onb-skeleton.hero{height:250px;margin-top:56px}
.onb-skeleton.card{height:230px;margin-top:var(--tt-space-base)}
/* Dock */
.onb-dock{position:fixed;left:0;right:0;bottom:0;z-index:var(--tt-z-sticky);padding:12px 20px calc(12px + env(safe-area-inset-bottom));background:var(--tt-bg);border-top:1px solid var(--tt-border)}
.onb-dock-inner{position:relative;max-width:560px;margin:0 auto;display:grid;gap:6px;justify-items:center}
.onb-cta{display:inline-flex;align-items:center;justify-content:center;gap:10px;width:100%;min-height:52px;padding:0 20px;border:0;border-radius:var(--tt-radius-full);background:var(--tt-primary);color:var(--tt-on-primary);font:700 17px var(--tt-font-sans);box-shadow:var(--tt-shadow-cta);cursor:pointer;transition:transform var(--tt-press-out),opacity var(--tt-transition-fast)}
.onb-cta:disabled{opacity:.45;box-shadow:none;cursor:not-allowed}
.onb-skip{min-height:40px;border:0;background:none;color:var(--tt-text-secondary);font:600 15px var(--tt-font-sans);text-decoration:underline;text-underline-offset:4px;cursor:pointer}
.onb-count{display:flex;align-items:center;gap:8px;margin:0 0 4px;font-size:15px;font-weight:600;color:var(--tt-ink)}
.onb-count svg{color:var(--tt-primary-active)}
.onb-count.muted{color:var(--tt-text-muted);font-weight:500}
.onb-toast{position:absolute;bottom:calc(100% + 20px);left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:8px;margin:0;padding:10px 16px;border-radius:var(--tt-radius-full);background:var(--tt-ink);color:var(--tt-bg);font-size:14px;font-weight:600;white-space:nowrap;box-shadow:var(--tt-shadow-lg)}
.onb-toast svg{color:var(--tt-ink)}
.onb-toast-enter-active,.onb-toast-leave-active{transition:opacity var(--tt-transition),transform var(--tt-transition)}
.onb-toast-enter-from,.onb-toast-leave-to{opacity:0;transform:translate(-50%,8px)}
/* Press feedback */
.onb-cta:active:not(:disabled),.onb-chip:active:not(:disabled),.onb-radio:active,.onb-small:active:not(:disabled),.onb-segment button:active{transform:scale(var(--tt-press-scale));transition:transform var(--tt-press-in)}
@media(hover:hover){.onb-cta:hover:not(:disabled){filter:brightness(1.04)}.onb-chip:hover:not([aria-pressed=true]),.onb-radio:hover:not([aria-checked=true]){border-color:var(--tt-text-muted)}}
.onb button:focus-visible,.onb a:focus-visible,.onb summary:focus-visible{outline:2px solid var(--tt-primary);outline-offset:2px}
@keyframes onb-rise{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
@keyframes onb-stamp{from{opacity:0;transform:rotate(-8deg) scale(1.15)}to{opacity:1;transform:rotate(-3deg) scale(1)}}
@keyframes onb-flash{0%{box-shadow:0 0 0 0 var(--tt-info)}100%{box-shadow:0 0 0 8px transparent}}
@keyframes onb-shimmer{to{background-position:-200% 0}}
@media(prefers-reduced-motion:reduce){.onb *{animation:none!important}.onb-cta,.onb-chip,.onb-radio,.onb-small,.onb-segment button,.onb-progress>span::after{transition:none!important;transform:none!important}.onb-saved-pill{transform:rotate(-3deg)!important}}
@media(max-width:380px){.onb h1{font-size:27px}.onb-chip{padding:0 13px;font-size:14px}.onb-segment button{font-size:14px}}
@media(min-width:761px){.onb{margin-top:0}.onb-hero{height:300px}}
</style>

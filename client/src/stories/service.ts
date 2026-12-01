import { db, storage } from '@/utils/cloudbase'
import { rpc } from '@/travel/service'
import { parseStoryDraft,peerRouteEvidence, type RouteStory, type RouteRelease, type StoryDraft, type StorySource, type StoryCosts } from '../../../server/shared/routeStories'
import { t } from '@/i18n'

function fail(error: unknown) { if (error) throw error }
export async function storySource(tripId: string): Promise<StorySource> { return rpc('cems_route_source',{p_trip:tripId}) }
export async function storyCosts(tripId: string, mode: StoryDraft['costMode'], tickets: string[]): Promise<StoryCosts> { return rpc('cems_route_costs',{p_trip:tripId,p_mode:mode,p_tickets:tickets}) }
export async function myStories(): Promise<RouteStory[]> { const {data,error}=await db.from('cems_route_story').select('id,trip_id,author_id,version,status,data,pending_snapshot,reason,updated_at').order('updated_at',{ascending:false});fail(error);return data||[] }
export async function saveStory(id:string,tripId:string,version:number,sourceVersion:number,data:StoryDraft,submit=false):Promise<RouteStory> { return rpc('cems_save_route_story',{p_id:id,p_trip:tripId,p_version:version,p_source_version:sourceVersion,p_data:parseStoryDraft(data,submit),p_submit:submit}) }
export async function withdrawStory(story:RouteStory):Promise<RouteStory>{return rpc('cems_withdraw_route_story',{p_id:story.id,p_version:story.version})}
export async function reviewStory(story:RouteStory,approve:boolean,reason=''):Promise<void>{return rpc('cems_review_route_story',{p_id:story.id,p_version:story.version,p_approve:approve,p_reason:reason})}
export async function routeReleases(country='',id=''):Promise<RouteRelease[]> {
  let query=db.from('cems_route_release').select('*').order('published_at',{ascending:false}).limit(100)
  if(id)query=query.eq('id',id)
  if(country)query=query.contains('data',{countries:[country]})
  const {data,error}=await query;fail(error);return data||[]
}
export async function searchPeerRoutes(query:string,country=''):Promise<unknown> {
  return peerRouteEvidence(await rpc('cems_route_knowledge',{p_query:query,p_country:country}))
}
export async function storyPhotoUrl(path:string):Promise<string>{const {data,error}=await storage.from('cems-private').createSignedUrl(path,60);fail(error);if(!data?.fullSignedURL)throw Error('STORY_PHOTO_UNAVAILABLE');return data.fullSignedURL}
/** Re-encode chosen photos so shared objects do not retain original EXIF metadata. */
export async function uploadStoryPhoto(uid:string,tripId:string,storyId:string,input:Blob):Promise<string>{
  if(!['image/jpeg','image/png','image/webp'].includes(input.type)||input.size>10*1024*1024)throw Error('STORY_INVALID_PHOTO')
  const bitmap=await createImageBitmap(input),factor=Math.min(1,1800/Math.max(bitmap.width,bitmap.height)),canvas=document.createElement('canvas')
  canvas.width=Math.max(1,Math.round(bitmap.width*factor));canvas.height=Math.max(1,Math.round(bitmap.height*factor))
  const context=canvas.getContext('2d');if(!context){bitmap.close();throw Error('STORY_INVALID_PHOTO')}
  context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close()
  const image=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('STORY_INVALID_PHOTO')),'image/jpeg',.86))
  const path=`${uid}/${tripId}/route-story/${storyId}/${crypto.randomUUID()}.jpg`
  const {error}=await storage.from('cems-private').upload(path,image,{contentType:'image/jpeg'});fail(error);return path
}
export async function reuseStoryPhoto(uid:string,tripId:string,storyId:string,path:string):Promise<string>{
  const url=await storyPhotoUrl(path),response=await fetch(url);if(!response.ok)throw Error('STORY_PHOTO_UNAVAILABLE')
  return uploadStoryPhoto(uid,tripId,storyId,await response.blob())
}
export function storyError(cause:unknown):string{
  const message=cause instanceof Error?cause.message:String((cause as {message?:string})?.message||'')
  const map:[string,string,string][]=[
    ['VERSION_CONFLICT','这篇分享已更新，请重新载入后核对。当前输入仍保留。','This story changed. Reload before saving; your edits remain here.'],
    ['STORY_SOURCE_CHANGED','原旅行已更新，请重新载入并核对实际路线。','The source trip changed. Reload and review your route.'],
    ['STORY_INCOMPLETE','请填写标题、至少20字感想、实际地点，并确认已完成及分享范围。','Add a title, at least 20 characters of reflection, actual stops, and confirm completion and audience.'],
    ['STORY_NOT_FINISHED','旅行尚未结束，先保存草稿，结束后再发布。','Save a draft now; publish after your trip ends.'],
    ['STORY_PHOTO','照片未能通过本人及来源检查，请重新选择。','This photo could not be verified. Please choose it again.'],
    ['STORY_ACCESS','只有旅行创建者、组长或已加入的同行者可以写这次体验。','Only the organizer or a joined traveler can write this story.'],
    ['STORY_GROUP','请重新选择你当前所属的小组。','Choose a group you currently belong to.'],
    ['STORY_COST','只有组织者可以分享团队记账汇总。','Only an organizer can share the trip ledger summary.'],
    ['STORY_INVALID','请核对地点、日期、时间和照片格式。','Check your stops, dates, times and photos.'],
    ['Isolated','云环境额度不足，服务暂不可用。输入仍保留。','The cloud service is stopped. Your edits remain here.'],
  ]
  for(const [code,zh,en]of map)if(message.includes(code))return t(zh,en)
  return t('操作暂未完成，请重试；保存结果不明时先重新载入核对。','The operation did not complete. Reload to check an uncertain save before retrying.')
}

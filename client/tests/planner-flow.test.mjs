import test from 'node:test'
import assert from 'node:assert/strict'
import { PLANNER_STEPS, guideChoices, guideRecommendationGoals, emptyJourney, readJourneyNotes, writeJourneyNotes, journeySummary, journeyGenerationNotes, replaceJourneyFreeNotes } from '../src/utils/plannerFlow.ts'

const guide = { title:'圣加仑慢游', spots:[{name:'修道院图书馆',reason:'巴洛克馆藏'},{name:'老城',reason:'步行'}], foods:[{name:'Biberli',reason:'当地甜点'}], route_hints:['图书馆之后去老城'], tips:['预留两小时'], notes:'不赶路' }

test('guide comes before choice and stable keys keep assistant navigation compatible', () => {
  assert.deepEqual(PLANNER_STEPS.map(step=>step.key), ['basic','style','guide','region','meet','lodging','gen'])
  assert.equal(PLANNER_STEPS[4].label, '来回信息')
})
test('guide and editorial route choices retain descriptions, deduplicate, and do not mutate selections', () => {
  const route = {days:[{places:[{name:'老城',description:'duplicate'},{name:'湖边',description:'散步'}]}]}
  assert.deepEqual(guideChoices(guide,route).map(item=>item.name), ['修道院图书馆','老城','Biberli','湖边'])
  assert.equal(guideChoices(guide)[0].reason,'巴洛克馆藏')
  assert.equal(guide.spots.length,2)
  assert.deepEqual(guideChoices(null),[])
})
test('recommendation request carries guide places, foods, route and tips through supported goals', () => {
  const text = guideRecommendationGoals('轻松步行',guide)
  for (const value of ['轻松步行','修道院图书馆','Biberli','图书馆之后去老城','预留两小时','不赶路','并非全部必去']) assert.ok(text.includes(value))
  assert.equal(guideRecommendationGoals('原偏好',null),'原偏好')
  assert.ok(guideRecommendationGoals('',{...guide,notes:'x'.repeat(10000)}).length < 6200)
})
test('day trip needs only origin and round trips without any airport or ticket fields', () => {
  const journey = {...emptyJourney(true),origin:'圣加仑大学'}
  const saved = writeJourneyNotes('晚餐前回家',journey,true)
  assert.deepEqual(readJourneyNotes(saved,true),{notes:'晚餐前回家',journey})
  assert.equal(journeySummary(journey,true),'从圣加仑大学出发（时间未定）；当天返回圣加仑大学')
  const generation = journeyGenerationNotes(saved,true)
  assert.ok(generation.includes('当天返回圣加仑大学'))
  assert.ok(generation.includes('晚餐前回家'))
  assert.ok(!generation.includes('[travel:'))
})
test('different end location persists independently of origin and only that option requires an endpoint', () => {
  const journey = {...emptyJourney(false),origin:'苏黎世 HB',startTime:'2026-10-17T09:00',endMode:'other',endPlace:'圣加仑火车站'}
  assert.deepEqual(readJourneyNotes(writeJourneyNotes('',journey)).journey,journey)
  assert.ok(journeySummary(journey).includes('行程在圣加仑火车站结束'))
  assert.throws(()=>writeJourneyNotes('',{...journey,endPlace:''}),/结束地点/)
  assert.doesNotThrow(()=>writeJourneyNotes('',emptyJourney(true),true))
  assert.doesNotThrow(()=>writeJourneyNotes('',{...journey,endMode:'open',endPlace:''}))
})
test('old notes, invalid markers and limits never cause silent data loss', () => {
  for (const notes of ['Existing note','中文备注\n第二行','[travel:v1]broken[/travel]','a\n[travel:v1]{}[/travel]']) {
    assert.equal(readJourneyNotes(notes,true).notes,notes)
    assert.equal(writeJourneyNotes(notes,emptyJourney(true),true),notes)
  }
  assert.equal(writeJourneyNotes('字'.repeat(500),emptyJourney(true),true).length,500)
  assert.throws(()=>writeJourneyNotes('字'.repeat(500),{...emptyJourney(true),origin:'大学'},true),/过长/)
})
test('assistant free-note edits preserve stored origin and return options', () => {
  const journey = {...emptyJourney(true),origin:'学校'}
  const current = writeJourneyNotes('old',journey,true)
  const edited = replaceJourneyFreeNotes(current,'new')
  assert.deepEqual(readJourneyNotes(edited,true),{notes:'new',journey})
  assert.equal(replaceJourneyFreeNotes('old','new'),'new')
})

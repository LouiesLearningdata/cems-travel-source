import test from 'node:test'
import assert from 'node:assert/strict'
import {CAMPUS_KNOWLEDGE,CAMPUS_PROMPT,campusBriefs,campusKnowledgeFor,campusSchoolFor} from '../shared/campusKnowledge.js'

test('school names in several spellings resolve to HSG; unknown schools get nothing',()=>{
  for(const name of ['University of St.Gallen','Universität St. Gallen','HSG','圣加仑大学','unisg'])assert.equal(campusSchoolFor(name)?.id,'unisg',name)
  assert.equal(campusSchoolFor(''),undefined)
  assert.deepEqual(campusKnowledgeFor('WU Vienna'),[])
  assert.ok(campusKnowledgeFor('HSG').length>=3)
})

test('the user’s two examples are recorded: block scheduling and course-dependent attendance',()=>{
  const ids=campusKnowledgeFor('HSG').map(e=>e.id)
  assert.ok(ids.includes('unisg-block-courses'))
  assert.ok(ids.includes('unisg-attendance-varies'))
})

test('every entry is official with a URL or a counted student report, and dated',()=>{
  for(const e of CAMPUS_KNOWLEDGE){
    if(e.source.kind==='official')assert.match(e.source.url,/^https:\/\//,e.id)
    else assert.ok(e.source.reports>=1&&e.source.cohort,e.id)
    assert.match(e.verifiedAt,/^\d{4}-\d{2}-\d{2}$/)
    assert.match(e.term,/^\d{4}-(?:spring|autumn)$/)
    for(const text of [e.claim,e.travelImpact])assert.ok(text.zh&&text.en,e.id)
  }
})

test('student reports are labelled as such and the prompt forbids advising to skip class',()=>{
  const attendance=campusBriefs(campusKnowledgeFor('HSG')).find(b=>b.topic==='attendance')!
  assert.match(attendance.source,/^student report/)
  assert.match(attendance.travelImpact,/不点名不等于可以缺课/)
  assert.match(CAMPUS_PROMPT,/不能建议用户逃课/)
})

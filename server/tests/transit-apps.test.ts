import test from 'node:test'
import assert from 'node:assert/strict'
import {transitAppQuery} from '../src/agent/travelStrategy.js'
import {researchTripPlan} from '../src/agent/tripResearch.js'
import type {TravelSearchResult} from '../shared/travelSearch.js'

test('transport-app searches name the usual local app so results find it', () => {
  assert.match(transitAppQuery('Paris'), /IDF Mobilités/)
  assert.match(transitAppQuery('法国 巴黎'), /IDF Mobilités/)
  assert.match(transitAppQuery('Tenerife'), /ten\+ móvil/)
  assert.match(transitAppQuery('维也纳'), /WienMobil/)
  assert.equal(transitAppQuery('Lyon'), 'Lyon public transport app tickets')
  assert.equal(transitAppQuery('Tallinn'), 'Tallinn public transport app tickets')
  assert.ok(transitAppQuery('x'.repeat(400)).length <= 200)
})

test('only transport apps backed by a search source reach the plan', async () => {
  const requests: string[] = []
  const search = async ({query}: {query: string}): Promise<TravelSearchResult> => {
    requests.push(query)
    const app = /app/.test(query)
    return {provider:'yuanbao',version:'standard',query,fetchedAt:'2026-11-19T08:00:00Z',requestId:'fixture',note:'Fixture',items:[{title:app?'ten+ móvil':'Tenerife',link:app?'https://titsa.com/app':'https://example.org/'+requests.length,snippet:app?'Pay with the ten+ móvil app and travel for less than with cash.':'Teide National Park visit.',site:app?'titsa.com':'example.org',source:'yuanbao',evidence:'search_snippet',publishedAt:null}]}
  }
  const analyze = async (context: {messages: {content: unknown}[]}) => {
    const data = JSON.parse(String(context.messages[0]!.content)), app = data.sources.find((s: {topic: string}) => s.topic === 'apps')
    return JSON.stringify({sights:[],facts:[],stayAreas:[],missing:[],transitApps:[
      {name:'ten+ móvil',use:'Buy and scan bus tickets on TITSA guaguas',why:'Cheaper than paying cash on board',sourceIds:[app.id]},
      {name:'Invented app',use:'Made up',why:'',sourceIds:['src-made-up']},
    ]})
  }
  const result = await researchTripPlan({departure:'Madrid',destination:'Tenerife'}, undefined, {search, tours:async()=>{throw Error('no dates')}, analyze} as never)
  assert.ok(requests.some(query => /ten\+ móvil/.test(query)))
  assert.deepEqual(result.transitApps?.map(app => app.name), ['ten+ móvil'])
  assert.ok(result.missing.some(line => /原文依据/.test(line)))
})

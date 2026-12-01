import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../../server/node_modules/esbuild/lib/main.js'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const folder = await mkdtemp(join(tmpdir(), 'cems-outline-test-'))
const output = join(folder, 'agent-store.mjs')
const mocks = {
  'test:state': `export const state={uid:'me',rows:[],calls:[],reloads:[],failInsert:false};`,
  'pinia': `export function defineStore(name,options){return()=>({...options.state(),...options.actions})}`,
  './auth': `import {state} from 'test:state';export const useAuthStore=()=>({get uid(){return state.uid}})`,
  './group': `import {state} from 'test:state';export const useGroupStore=()=>({proposals:[{id:3,group_id:7}],loadProposals:async id=>{state.reloads.push(id)}})`,
  '@/utils/cloudbase': `import {state} from 'test:state';
    const failure=()=>({data:null,error:new Error('synthetic insert failure')});
    export const db={
      async rpc(name,args){
        state.calls.push({kind:'rpc',name,args:structuredClone(args)});
        if(name!=='apply_outline_to_itinerary')throw new Error('Unexpected RPC');
        // The RPC contract stages replacement and commits only when all inserts succeed.
        const retained=state.rows.filter(row=>row.proposal_id!==args.p_proposal_id||row.source!=='agent');
        if(state.failInsert)return failure();
        state.rows=[...retained,...structuredClone(args.p_rows)];
        return{data:args.p_rows.length,error:null};
      },
      from(table){let op='',rows,filters=[];const q={
        delete(){op='delete';return q},insert(value){op='insert';rows=value;return q},eq(key,value){filters.push([key,value]);return q},
        then(resolve,reject){return Promise.resolve().then(()=>{
          state.calls.push({kind:op,table});
          if(op==='delete')state.rows=state.rows.filter(row=>!filters.every(([key,value])=>row[key]===value));
          if(op==='insert'){if(state.failInsert)return failure();state.rows.push(...structuredClone(rows))}
          return{data:null,error:null}
        }).then(resolve,reject)}
      };return q}
    }`,
}
await build({ stdin: { contents: `export * from ${JSON.stringify(fileURLToPath(new URL('../src/stores/agent.ts', import.meta.url)))};export {state} from 'test:state'`, resolveDir: process.cwd() }, bundle: true, platform: 'node', format: 'esm', outfile: output, plugins: [{ name: 'controlled-outline-store', setup(builder) {
  builder.onResolve({ filter: /.*/ }, args => Object.hasOwn(mocks, args.path) ? { path: args.path, namespace: 'mock' } : args.path === '@/utils/transport' ? { path: fileURLToPath(new URL('../src/utils/transport.ts', import.meta.url)) } : undefined)
  builder.onLoad({ filter: /.*/, namespace: 'mock' }, args => ({ contents: mocks[args.path], loader: 'js' }))
} }] })
const { useAgentStore, state } = await import(pathToFileURL(output).href)
const segment = { from: 'Place A', to: 'Place B', mode: 'train', line: 'S1', duration: '20 min', fare: 'verify', tip: 'confirm first' }
const place = name => ({ name, search_query: name + ' local', description: 'Description', visit_duration: '1 hour', tips: 'Tips', image_url: 'https://example.test/photo', lat: 47, lon: 8, address: 'Street', mountain_trail_id: 'trail-1' })
const outline = () => ({ days: [{ date: '2026-10-23', theme: 'Lakes', weather: { summary: 'Verify', source: 'unavailable' }, transport: { city: 'Zurich', summary: 'Local train', modes: ['train'], segments: [segment] }, places: [place('Place A'), place('Place B')] }] })
function reset() { Object.assign(state, { uid: 'me', calls: [], reloads: [], failInsert: false, rows: [
  { id: 1, proposal_id: 3, source: 'manual', content: 'Keep manual' },
  { id: 2, proposal_id: 3, source: 'agent', content: 'Keep until commit' },
  { id: 3, proposal_id: 4, source: 'agent', content: 'Keep other trip' },
] }) }

test('the real store replaces outlines through one RPC and preserves existing detail and transport fields', async () => {
  reset(); const input = outline(), snapshot = structuredClone(input)
  await useAgentStore().applyOutlineToItinerary(3, input)
  assert.deepEqual(state.calls.map(call => call.kind), ['rpc'])
  assert.equal(state.calls[0].name, 'apply_outline_to_itinerary')
  assert.equal(state.calls[0].args.p_proposal_id, 3)
  const rows = state.calls[0].args.p_rows
  assert.equal(rows.length, 2)
  assert.deepEqual(rows[0], { proposal_id: 3, itinerary_date: '2026-10-23', category: 'attraction', content: 'Place A', sort_order: 0, source: 'agent', detail: {
    name: 'Place A', search_query: 'Place A local', description: 'Description', visit_duration: '1 hour', tips: 'Tips', image_url: 'https://example.test/photo', lat: 47, lon: 8, address: 'Street', mountain_trail_id: 'trail-1', theme: 'Lakes', weather: input.days[0].weather,
    day_transport: { city: 'Zurich', summary: 'Local train', modes: ['train'] }, transport_to_next: segment,
  } })
  assert.equal(rows[1].detail.transport_to_next, null)
  assert.ok(state.rows.some(row => row.content === 'Keep manual'))
  assert.ok(state.rows.some(row => row.content === 'Keep other trip'))
  assert.deepEqual(state.reloads, [7]); assert.deepEqual(input, snapshot)
})

test('an insert failure leaves every previous itinerary row intact and never refreshes as success', async () => {
  reset(); const before = structuredClone(state.rows); state.failInsert = true
  await assert.rejects(useAgentStore().applyOutlineToItinerary(3, outline()), /synthetic insert failure/)
  assert.deepEqual(state.rows, before)
  assert.deepEqual(state.calls.map(call => call.kind), ['rpc'])
  assert.deepEqual(state.reloads, [])
})

test('outline conversion completes before persistence, so malformed input cannot delete saved rows', async () => {
  reset(); const before = structuredClone(state.rows), invalid = outline(); invalid.days[0].places[0].name = null
  await assert.rejects(useAgentStore().applyOutlineToItinerary(3, invalid))
  assert.deepEqual(state.rows, before); assert.deepEqual(state.calls, [])
})

test('an empty outline still uses the transaction RPC to clear only agent rows', async () => {
  reset(); await useAgentStore().applyOutlineToItinerary(3, { days: [] })
  assert.deepEqual(state.calls, [{ kind: 'rpc', name: 'apply_outline_to_itinerary', args: { p_proposal_id: 3, p_rows: [] } }])
  assert.deepEqual(state.rows.map(row => row.content), ['Keep manual', 'Keep other trip'])
})

test('anonymous callers and invalid proposal identifiers do not start a write', async () => {
  reset(); state.uid = ''
  await assert.rejects(useAgentStore().applyOutlineToItinerary(3, outline()), /登录/)
  state.uid = 'me'
  for (const id of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) await assert.rejects(useAgentStore().applyOutlineToItinerary(id, outline()))
  assert.deepEqual(state.calls, [])
})

test('the migration keeps replacement within caller RLS and a serialized database transaction', async () => {
  const directory = new URL('../../cloudbase/migrations/', import.meta.url)
  const sql = (await Promise.all((await readdir(directory)).sort().map(name => readFile(new URL(name, directory), 'utf8')))).join('\n')
  const match = sql.match(/CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+public\.apply_outline_to_itinerary\([\s\S]*?\$\$;/i)
  assert.ok(match, 'A transaction RPC migration is required')
  const definition = match[0]
  assert.match(definition, /SECURITY\s+INVOKER/i)
  assert.match(definition, /auth\.uid\(\)\s+IS\s+NULL\s+OR\s+NOT\s+public\.is_proposal_member\(p_proposal_id\)/i)
  assert.match(definition, /SET\s+search_path\s*=\s*pg_catalog,\s*public/i)
  assert.match(definition, /DELETE\s+FROM\s+public\.travel_itinerary\s+WHERE\s+proposal_id\s*=\s*p_proposal_id\s+AND\s+source\s*=\s*'agent'/i)
  assert.ok(definition.indexOf('pg_advisory_xact_lock') < definition.indexOf('DELETE FROM'))
  assert.match(definition, /SELECT\s+p_proposal_id,\s*x\.itinerary_date,\s*'attraction',\s*x\.content,\s*x\.sort_order,\s*'agent',\s*x\.detail/i)
  assert.doesNotMatch(definition, /EXCEPTION\s+WHEN/i, 'Insert errors must roll back the preceding delete')
  assert.match(sql, /REVOKE\s+ALL\s+ON\s+FUNCTION\s+public\.apply_outline_to_itinerary\(bigint,\s*jsonb\)\s+FROM\s+PUBLIC,\s*anon/i)
  assert.match(sql, /GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+public\.apply_outline_to_itinerary\(bigint,\s*jsonb\)\s+TO\s+authenticated/i)
})

test.after(async () => { await rm(folder, { recursive: true, force: true }) })

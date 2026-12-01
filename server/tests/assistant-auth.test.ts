import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { assistantRouter } from '../src/routes/assistant.js';

test('assistant authenticates Google sessions before parsing or calling PI, with bounded payloads', async () => {
  const app = express(); app.use(express.json()); app.use('/api/assistant', assistantRouter);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  const address = server.address(); assert.ok(address && typeof address === 'object');
  const base = 'http://127.0.0.1:' + address.port;
  const realFetch = globalThis.fetch;
  let gatewayRequests = 0;
  globalThis.fetch = async (input, init) => {
    assert.ok(String(input).endsWith('/rpc/cems_identity'), 'Tests must never call an external model');
    gatewayRequests++;
    const header = new Headers(init?.headers).get('Authorization');
    if (header === 'Bearer invalid') return new Response('{}', {status:401});
    return new Response(JSON.stringify({uid:'synthetic-user',google:header !== 'Bearer non-google'}), {status:200});
  };
  const request = (body: unknown, token?: string) => realFetch(base + '/api/assistant/chat-stream', {
    method:'POST', headers:{'Content-Type':'application/json', ...(token ? {Authorization:'Bearer ' + token} : {})}, body:JSON.stringify(body),
  });
  try {
    assert.equal((await request({})).status,401); assert.equal(gatewayRequests,0);
    assert.equal((await request({},'invalid')).status,401);
    assert.equal((await request({},'non-google')).status,403);
    for (const body of [
      {message:'',pageContext:{route:'/trip/3'}},
      {message:'hello',pageContext:{route:'/trip/3',proposalId:-1}},
      {message:'x'.repeat(16001),pageContext:{route:'/trip/3'}},
      {message:'hello',pageContext:{route:'/trip/3'},tool_results:Array.from({length:25},()=>({tool:'get_current_trip',ok:true}))},
      {message:'hello',pageContext:{route:'/travel/current',tripId:'not-a-uuid'}},
      {message:'hello',pageContext:{route:'/travel/current',tripId:'12345678-1234-4234-8234-123456789abc',proposalId:3}},
      {message:'hello',pageContext:{route:'/trip/3'},tool_results:[{tool:'get_current_trip',args:{proposalId:99},ok:true}]},
      {message:'hello',pageContext:{route:'/trip/3'},tool_results:[{tool:'search_library',args:{query:'x'.repeat(101)},ok:true}]},
    ]) assert.equal((await request(body,'valid')).status,400);
  } finally { globalThis.fetch = realFetch; server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
});

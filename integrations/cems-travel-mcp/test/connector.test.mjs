import test from 'node:test'
import assert from 'node:assert/strict'
import {endpoint,sameOrigin} from '../bin/cems-travel.mjs'
test('connector confines credentials to a verified endpoint',()=>{assert.equal(endpoint().href,'http://127.0.0.1:8788/mcp');assert.equal(endpoint('https://example.org/mcp').hostname,'example.org');for(const u of ['http://example.org/mcp','https://user:password@example.org/mcp','https://example.org/mcp?token=abc','https://example.org/mcp#token'])assert.throws(()=>endpoint(u));assert.throws(()=>sameOrigin('https://other.example/token',new URL('https://example.org/mcp')));assert.equal(sameOrigin('https://example.org/token',new URL('https://example.org/mcp')),'https://example.org/token')})

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canonicalLocalLogin } from '../shared/auth.js';
test('unregistered local preview returns to the documented callback origin before OAuth state is created',()=>{
 const target=canonicalLocalLogin('http://127.0.0.1:5174/#/auth','/travel/new?destination=swiss');
 assert.equal(new URL(target!).origin,'http://localhost:5173');
 assert.equal(new URLSearchParams(new URL(target!).hash.split('?')[1]).get('redirect'),'/travel/new?destination=swiss');
 assert.equal(canonicalLocalLogin('http://localhost:5173/#/auth','/home'),null);
 assert.equal(canonicalLocalLogin('https://travel-time-matcher.netlify.app/#/auth','/home'),null);
});

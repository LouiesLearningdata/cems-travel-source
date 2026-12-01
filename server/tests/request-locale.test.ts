import test from 'node:test';
import assert from 'node:assert/strict';
import { localizedModelContext, requestLocale, withRequestLocale } from '../src/utils/requestLocale.js';

test('concurrent model requests preserve their own response language and leave stored input unchanged', async () => {
  const context = { systemPrompt: 'Keep the schema and permissions.', messages: [] }, original = structuredClone(context);
  const [english, chinese] = await Promise.all([
    withRequestLocale('en-US', async () => { await new Promise(resolve => setTimeout(resolve, 5)); return localizedModelContext(context); }),
    withRequestLocale('zh-CN', async () => { await Promise.resolve(); return localizedModelContext(context); }),
  ]);
  assert.match(english.systemPrompt!, /Interface response language: English/);
  assert.match(chinese.systemPrompt!, /Interface response language: Simplified Chinese/);
  assert.deepEqual(context, original); assert.equal(requestLocale(), undefined); assert.equal(localizedModelContext(context), context);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import type { Response } from 'express';
import { sendError } from '../src/utils/http.js';
import { LlmError } from '../src/llm.js';

test('HTTP errors preserve model timeout and failure categories without raw provider details', () => {
  for (const [code, expected] of [['llm_timeout', 504], ['llm_unavailable', 502], ['llm_bad_response', 502]] as const) {
    let status = 0;
    let body: unknown;
    const response = { status(value: number) { status = value; return this; }, json(value: unknown) { body = value; } };
    sendError(response as Response, new LlmError(code, 'Safe model error'));
    assert.equal(status, expected);
    assert.deepEqual(body, { error:{ code, message:'Safe model error' } });
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { config } from '../src/config.js';
import { speechSession } from '../src/travel/providers.js';

test('fresh deployments default both speech languages to the purchased large-model 2.0 tier', () => {
  const env: NodeJS.ProcessEnv = { ...process.env, DOTENV_CONFIG_PATH:'/nonexistent/cems-speech-test.env' };
  delete env.TENCENT_ASR_ENGINE_ZH; delete env.TENCENT_ASR_ENGINE_EN;
  const child = spawnSync(process.execPath, ['--import', new URL('../node_modules/tsx/dist/loader.mjs', import.meta.url).pathname, '--input-type=module', '-e', `import {config} from ${JSON.stringify(new URL('../src/config.ts', import.meta.url).href)}; console.log(JSON.stringify([config.travel.asrEngineZh, config.travel.asrEngineEn]))`], { env, encoding:'utf8' });
  assert.equal(child.status, 0);
  assert.deepEqual(JSON.parse(child.stdout), ['16k_zh_en_2.0', '16k_zh_en_2.0']);
});

test('large-model sessions sign the exact engine and PCM format without enabling paid speaker features', () => {
  const saved = { ...config.travel };
  Object.assign(config.travel, { asrAppId:'1234567890', asrSecretId:'synthetic-id', asrSecretKey:'synthetic-key', asrEngineZh:'16k_zh_en_2.0', asrEngineEn:'16k_zh_en_2.0' });
  try {
    const ids = new Set<string>();
    for (const lang of ['zh-CN', 'en-US']) {
      const now = Date.UTC(2026, 9, 21), session = speechSession(lang, now), url = new URL(session.url);
      assert.equal(url.origin, 'wss://asr.cloud.tencent.com'); assert.equal(url.pathname, '/asr/v2/1234567890');
      assert.equal(url.searchParams.get('engine_model_type'), '16k_zh_en_2.0');
      assert.equal(url.searchParams.get('voice_format'), '1'); assert.equal(url.searchParams.get('needvad'), '1');
      assert.equal(session.expiresAt, now + 120000); assert.equal(session.maxSeconds, 60);
      assert.deepEqual([...url.searchParams.keys()].sort(), ['engine_model_type','expired','filter_empty_result','needvad','nonce','secretid','signature','timestamp','voice_format','voice_id']);
      const signature = url.searchParams.get('signature'); url.searchParams.delete('signature');
      assert.equal(signature, createHmac('sha1', 'synthetic-key').update(url.host + url.pathname + '?' + url.searchParams.toString()).digest('base64'));
      ids.add(url.searchParams.get('voice_id')!);
      assert.ok(!JSON.stringify(session).includes('synthetic-key'));
    }
    assert.equal(ids.size, 2);
  } finally { Object.assign(config.travel, saved); }
});

test('missing speech credentials fail locally without producing a fallback session', () => {
  const saved = config.travel.asrSecretKey;
  Object.assign(config.travel, { asrSecretKey:'' });
  try { assert.throws(() => speechSession('zh-CN'), /腾讯语音服务尚未配置/); }
  finally { Object.assign(config.travel, { asrSecretKey:saved }); }
});

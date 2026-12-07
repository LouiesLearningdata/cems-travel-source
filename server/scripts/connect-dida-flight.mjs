import { createServer } from 'node:http';
import { auth } from '@modelcontextprotocol/sdk/client/auth.js';
import { pathToFileURL } from 'node:url';
import dotenv from 'dotenv';
import {
  didaClient, didaFetch, didaFileStore, didaOAuthProvider, didaResources,
  DidaAuthorizationRequired, sealDidaSession, withDidaClient,
} from '../src/dida/oauth.ts';
import { searchDida } from '../src/dida/search.ts';

dotenv.config({ path: new URL('../.env', import.meta.url) });
// --dir <folder> keeps a separate session away from local development.
// --api <backend URL> is used by live-login, which authorizes the live site's session through the backend callback.
const args = process.argv.slice(2);
const option = name => { const index = args.indexOf(name); return index >= 0 ? args.splice(index, 2)[1] : ''; };
const folder = option('--dir');
const api = option('--api').replace(/\/$/, '');
const [command, kind = 'flight'] = args;
const store = folder ? didaFileStore(pathToFileURL(folder.replace(/\/?$/, '/'))) : didaFileStore();

async function login(kind) {
  const { endpoint, scope } = didaResources[kind];
  const callback = didaClient().redirectUri;
  if (!['127.0.0.1', 'localhost'].includes(callback.hostname)) throw new Error('DIDA_REDIRECT_URI must be a loopback URL for local login');
  const session = await store.load(kind);
  let link;
  const provider = didaOAuthProvider(kind, session, store, { onRedirect: url => { link = url; } });
  const state = provider.state();
  let resolve;
  const received = new Promise(done => { resolve = done; });
  let accepted = false;
  const server = createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    const url = new URL(req.url?.startsWith('/') ? req.url : '/', callback.origin);
    if (req.method !== 'GET' || url.pathname !== callback.pathname) {
      res.writeHead(404).end();
      return;
    }
    const code = url.searchParams.get('code');
    if (!link || accepted || url.searchParams.get('state') !== state || !code) {
      res.writeHead(400).end('没有收到有效的 Dida 授权结果。');
      return;
    }
    accepted = true;
    res.writeHead(200).end('已收到授权回调。请返回 CEMS Travel 查看连接结果。');
    resolve(code);
  });
  const timeout = setTimeout(() => resolve(null), 300000);
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(Number(callback.port || 80), callback.hostname, resolve);
    });
    const options = { serverUrl: endpoint, scope, fetchFn: didaFetch };
    if (await auth(provider, options) === 'REDIRECT') {
      console.log('在这台 Mac 的浏览器里打开 Dida 授权页：');
      console.log(link.href);
      const code = await received;
      if (!code) throw new Error('Authorization timed out');
      if (await auth(provider, { ...options, authorizationCode: code }) !== 'AUTHORIZED') {
        throw new DidaAuthorizationRequired();
      }
    }
  } finally {
    clearTimeout(timeout);
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
}

async function liveLogin(kind) {
  // The backend keeps the client secret; this only asks it for the authorization page.
  const secret = process.env.DIDA_TOKEN_SECRET;
  if (!secret || !api) throw new Error('live-login needs DIDA_TOKEN_SECRET in server/.env and --api <backend URL>');
  const res = await fetch(api + '/api/dida/oauth/start', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Dida-Admin-Key': secret },
    body: JSON.stringify({ kind }), signal: AbortSignal.timeout(30000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.url) throw new Error('Backend refused: ' + (body.message || res.status));
  console.log('在浏览器里打开 Dida 授权页并同意，完成后页面会显示「授权完成」：');
  console.log(body.url);
}

try {
  if (!['login', 'live-login', 'tools', 'test', 'seal'].includes(command) || !Object.hasOwn(didaResources, kind)) {
    console.error('用法：connect-dida-flight.mjs login|live-login|tools|test|seal [flight|hotel] [--dir 文件夹] [--api 后端地址]');
    process.exitCode = 2;
  } else if (command === 'live-login') {
    await liveLogin(kind);
  } else if (command === 'seal') {
    // Prints only the AES-GCM sealed session for cems_dida_session; tokens are never printed.
    const secret = process.env.DIDA_TOKEN_SECRET;
    if (!secret) throw new Error('DIDA_TOKEN_SECRET is not set in server/.env');
    const session = await store.load(kind);
    if (!session.tokens?.refresh_token) throw new Error('No authorized session in this folder');
    console.log(sealDidaSession(session, secret));
  } else {
    if (command === 'login') await login(kind);
    const signal = AbortSignal.timeout(35000);
    await withDidaClient(kind, store, signal, async client => {
      const result = await client.listTools(undefined, { signal });
      const names = result.tools.map(tool => tool.name).filter(name => didaResources[kind].tools.includes(name));
      if (!names.length) throw new Error('No supported search tools');
      console.log('可用搜索工具：' + names.join(', '));
    });
    if (command !== 'tools') {
      const testDate = offset => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
      const query = kind === 'flight'
        ? { kind, from: 'ZRH', to: 'BCN', departureDate: testDate(14), adults: 1, currency: 'CHF' }
        : { kind, city: 'Barcelona', country: 'Spain', countryCode: 'ES', checkIn: testDate(14), checkOut: testDate(15), adults: 2 };
      const result = await searchDida(query, store, AbortSignal.timeout(40000));
      console.log('只读查询完成 · ' + result.provider + ' · 匹配结果 ' + result.resultCount);
      if (result.excludedLocationCount) console.log('已过滤地点无法核对的结果 ' + result.excludedLocationCount);
    }
  }
} catch (error) {
  const reason = error.message?.startsWith('Backend refused') || error.message?.startsWith('live-login') || error.message?.startsWith('DIDA_REDIRECT_URI') ? error.message
    : error.message === 'Dida client is not configured' ? '请在 server/.env 配置 DIDA_CLIENT_ID、DIDA_CLIENT_SECRET、DIDA_REDIRECT_URI'
    : error.code === 'EADDRINUSE' ? '本地回调端口正在使用'
    : error.code === 'EACCES' ? '本地回调端口需要管理员权限，请把 DIDA_REDIRECT_URI 设成带端口的地址（如 http://127.0.0.1:8791/oauth/callback）'
    : error.message === 'Authorization timed out' ? '等待授权超时'
      : error instanceof DidaAuthorizationRequired ? '请重新运行登录授权'
        : '无法完成 Dida 授权或搜索工具验证';
  console.error(reason + '。');
  process.exitCode = 1;
}

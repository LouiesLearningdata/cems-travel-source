import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { config } from '../src/config.js';
import { parseLocalTestAccounts } from '../shared/localTest.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const team = process.argv.includes('--team');
const accountFile = team ? 'team-test-accounts.json' : 'local-test-account.json';
const file = fileURLToPath(new URL(`../data/${accountFile}`, import.meta.url));
// Only this launcher reads the private file. Passwords and raw rows never enter child environments.
const saved: unknown = JSON.parse(await readFile(file, 'utf8'));
const rows = team && saved && typeof saved === 'object' ? (saved as { accounts?: unknown }).accounts : [saved];
const accounts = parseLocalTestAccounts(rows);
if (!accounts.length || (team && accounts.length !== 3) || !config.travel.serviceKey) throw new Error('缺少有效的本机测试账号或服务端配置（团队模式需要 3 个账号）');
const expiresAt = new Date(Date.now() + 8 * 3600000).toISOString();
async function access(uid: string, open: boolean, force = false) {
  // A previous launcher must never revoke a newer launcher's window.
  const filter = open ? '?on_conflict=uid' : `?uid=eq.${encodeURIComponent(uid)}${force ? '' : '&expires_at=eq.' + encodeURIComponent(expiresAt)}`;
  const response = await fetch(`https://${config.travel.envId}.api.tcloudbasegateway.com/v1/rdb/rest/cems_test_access${filter}`, {
    method: open ? 'POST' : 'PATCH', signal: AbortSignal.timeout(15000),
    headers: { Authorization: `Bearer ${config.travel.serviceKey}`, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify(open ? { uid, enabled_at: new Date().toISOString(), expires_at: expiresAt } : { expires_at: new Date(0).toISOString() }),
  });
  if (!response.ok) throw new Error(`测试权限更新失败 (${response.status})`);
}
async function revoke(uids: string[], force = false) {
  const results = await Promise.allSettled(uids.map(uid => access(uid, false, force)));
  if (results.some(result => result.status === 'rejected')) throw new Error('部分测试账号权限收回失败');
}
// --stop also revokes windows left by interrupted local processes.
if (process.argv.includes('--stop')) {
  await revoke(accounts.map(account => account.uid), true);
  console.log(`${accounts.length} 个测试账号访问已关闭`);
} else {
  const granted: string[] = [];
  try {
    for (const account of accounts) { await access(account.uid, true); granted.push(account.uid); }
  } catch (error) {
    await revoke(granted).catch(() => console.error('部分测试权限收回失败，将在本次有效期结束时自动失效'));
    throw error;
  }
  const first = accounts[0];
  const common = { ...process.env, NODE_ENV: 'development' };
  const backend = spawn(process.execPath, ['--import', './node_modules/tsx/dist/loader.mjs', 'src/index.ts'], {
    cwd: root + 'server', stdio: 'inherit', env: { ...common, LOCAL_TEST_MODE: 'true', LOCAL_TEST_UID: first.uid,
      LOCAL_TEST_UIDS: JSON.stringify(accounts.map(account => account.uid)), LOCAL_TEST_EXPIRES_AT: expiresAt },
  });
  const frontend = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5173', '--strictPort'], {
    cwd: root + 'client', stdio: 'inherit', env: { ...common, VITE_API_URL: 'http://127.0.0.1:' + config.port,
      VITE_LOCAL_TEST_MODE: 'true', VITE_LOCAL_TEST_UID: first.uid, VITE_LOCAL_TEST_USERNAME: first.username,
      VITE_LOCAL_TEST_ACCOUNTS: JSON.stringify(accounts), VITE_LOCAL_TEST_EXPIRES_AT: expiresAt },
  });
  let stopping = false;
  const timer = setTimeout(() => { void stop(); }, Math.max(1, Date.parse(expiresAt) - Date.now()));
  async function stop() {
    if (stopping) return;
    stopping = true; backend.kill('SIGTERM'); frontend.kill('SIGTERM'); clearTimeout(timer);
    try { await revoke(granted); console.log('本地服务已停止，所有测试账号访问权限已收回'); }
    catch { console.error('本地服务已停止；部分云端权限收回失败，将在本次有效期结束时自动失效'); process.exitCode = 1; }
  }
  for (const child of [backend, frontend]) { child.once('exit', () => { void stop(); }); child.once('error', () => { void stop(); }); }
  process.once('SIGINT', () => { void stop(); }); process.once('SIGTERM', () => { void stop(); });
  console.log(`本地测试：http://127.0.0.1:5173/#/auth · ${accounts.length} 个账号 · 有效至 ${new Date(expiresAt).toLocaleString('zh-CN')}`);
  console.log(`密码保存在 server/data/${accountFile}，仅在登录页输入；关闭此进程即停止测试。`);
}

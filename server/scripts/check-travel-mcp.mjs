import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { tsImport } from 'tsx/esm/api';

dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)) });

const providers = {
  'dida-hotel': {
    url: process.env.DIDA_HOTEL_MCP_URL || 'https://mcp.rollinggo.ai/mcp',
    credentials: { DIDA_HOTEL_MCP_KEY: process.env.DIDA_HOTEL_MCP_KEY },
    headers: () => ({ Authorization: 'Bearer ' + process.env.DIDA_HOTEL_MCP_KEY }),
  },
  'dida-flight': {
    url: process.env.DIDA_FLIGHT_MCP_URL || 'https://mcp.rollinggo.cn/mcp/flight',
    credentials: { DIDA_FLIGHT_MCP_KEY: process.env.DIDA_FLIGHT_MCP_KEY },
    headers: () => ({ Authorization: 'Bearer ' + process.env.DIDA_FLIGHT_MCP_KEY }),
  },
  booking: {
    url: 'https://demandapi-mcp.booking.com/v1/sp/mcp/',
    credentials: {
      BOOKING_AFFILIATE_ID: process.env.BOOKING_AFFILIATE_ID,
      BOOKING_DEMAND_API_KEY: process.env.BOOKING_DEMAND_API_KEY,
    },
    headers: () => ({
      'x-booking-affiliate-id': process.env.BOOKING_AFFILIATE_ID,
      'x-booking-authorization': process.env.BOOKING_DEMAND_API_KEY,
    }),
  },
  trainline: {
    url: process.env.TRAINLINE_MCP_URL,
    credentials: { TRAINLINE_MCP_URL: process.env.TRAINLINE_MCP_URL },
    headers: () => process.env.TRAINLINE_MCP_TOKEN
      ? { Authorization: 'Bearer ' + process.env.TRAINLINE_MCP_TOKEN }
      : {},
  },
};

function endpoint(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error('Invalid supplier endpoint');
  }
  return url;
}

function placeholder(value) {
  return !value?.trim() || /^YOUR[-_]/i.test(value.trim());
}

async function testSearch(kind) {
  const { searchPartner, PartnerSearchError } = await tsImport('../local-preview/partnerSearch.ts', import.meta.url);
  const now = Date.now();
  const day = offset => new Date(now + offset * 86400000).toISOString().slice(0, 10);
  const query = kind === 'booking'
    ? { kind, destination: 'Barcelona, Spain', checkIn: day(14), checkOut: day(15), adults: 2, rooms: 1,
        bookerCountry: 'ch', locale: 'en-GB', currency: 'CHF' }
    : { kind, origin: 'London St Pancras International', destination: 'Paris Gare du Nord',
        outboundDateTime: day(14) + 'T10:00:00Z', mode: 'journeys' };
  try {
    const result = await searchPartner(query, AbortSignal.timeout(40000));
    console.log(result.provider + ' · 只读查询完成 · ' + (result.resultCount === undefined ? '收到班次说明' : '匹配结果 ' + result.resultCount));
    return true;
  } catch (error) {
    console.error(error instanceof PartnerSearchError ? error.message : '供应商查询暂时无法完成。');
    return false;
  }
}

async function check(name, provider) {
  const missing = Object.entries(provider.credentials)
    .filter(([, value]) => placeholder(value))
    .map(([key]) => key);
  if (missing.length) {
    console.log(name + ' · 待配置 ' + missing.join(', '));
    return false;
  }

  const client = new Client({ name: 'cems-travel-local-check', version: '0.1.0' });
  const signal = AbortSignal.timeout(20000);
  try {
    await client.connect(new StreamableHTTPClientTransport(endpoint(provider.url), {
      requestInit: { headers: provider.headers(), redirect: 'error' },
    }), { signal });

    const names = new Set();
    const cursors = new Set();
    let cursor;
    do {
      const result = await client.listTools({ cursor }, { signal });
      for (const tool of result.tools) names.add(tool.name);
      cursor = result.nextCursor;
      if (cursor && cursors.has(cursor)) throw new Error('Invalid supplier pagination');
      cursors.add(cursor);
    } while (cursor);

    const tools = [...names].sort();
    console.log(name + (tools.length ? ' · ' + tools.join(', ') : ' · 已连接，账号未返回工具'));
    return tools.length > 0;
  } catch (error) {
    // Upstream errors can include internal URLs or credential material.
    const diagnostic = error.code === 401 || error.code === 403
      ? '认证失败，请核对凭据或账号权限'
      : signal.aborted ? '连接超时' : '连接失败，请核对端点、网络或 MCP 协议';
    console.error(name + ' · ' + diagnostic);
    return false;
  } finally {
    await client.close();
  }
}

const args = process.argv.slice(2);
const runSearch = args.includes('--test-search');
const names = args.filter(arg => arg !== '--test-search');
if (runSearch && (names.length !== 1 || !['booking', 'trainline'].includes(names[0]))) {
  console.error('只读搜索用法：node scripts/check-travel-mcp.mjs booking|trainline --test-search');
  process.exitCode = 2;
} else if (names.some(name => !Object.hasOwn(providers, name))) {
  console.error('可选供应商：' + Object.keys(providers).join(', '));
  process.exitCode = 2;
} else {
  const requested = names.length ? [...new Set(names)] : Object.keys(providers);
  const checks = await Promise.all(requested.map(name => runSearch ? testSearch(name) : check(name, providers[name])));
  if (checks.some(ok => !ok)) process.exitCode = 1;
}

import { UnauthorizedError } from '@modelcontextprotocol/sdk/client/auth.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { AjvJsonSchemaValidator } from '@modelcontextprotocol/sdk/validation/ajv';
import { CallToolResultSchema, type CallToolResult, type Tool } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import type { PartnerSearch } from '../shared/partnerSearch.js';
import { combineSignals } from '../src/utils/abort.js';

export class PartnerSearchError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

function setting(name: string) {
  const value = process.env[name]?.trim();
  return value && !/^YOUR[-_]/i.test(value) ? value : undefined;
}

function connection(kind: PartnerSearch['kind']) {
  const headers: Record<string, string> = {};
  if (kind === 'booking') {
    const id = setting('BOOKING_AFFILIATE_ID'), key = setting('BOOKING_DEMAND_API_KEY');
    if (!id || !/^\d+$/.test(id) || !key) throw new PartnerSearchError(503, 'Booking.com 网站合作凭据尚未配置完整。');
    headers['x-booking-affiliate-id'] = id;
    headers['x-booking-authorization'] = key;
    return { url: new URL('https://demandapi-mcp.booking.com/v1/sp/mcp/'), headers };
  }
  const endpoint = setting('TRAINLINE_MCP_URL');
  if (!endpoint || !URL.canParse(endpoint)) throw new PartnerSearchError(503, '尚未配置 Trainline 为网站提供的 MCP 地址。');
  const url = new URL(endpoint);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new PartnerSearchError(503, 'Trainline 网站 MCP 地址配置无效。');
  }
  const token = setting('TRAINLINE_MCP_TOKEN');
  if (token) headers.Authorization = 'Bearer ' + token;
  return { url, headers };
}

function toolRequest(query: PartnerSearch) {
  if (query.kind === 'booking') return {
    names: ['accommodations_search', 'accommodations_search_v2'],
    args: { destination: query.destination, checkin_date: query.checkIn, checkout_date: query.checkOut,
      number_of_adults: query.adults, number_of_rooms: query.rooms, user_country_code: query.bookerCountry.toLowerCase(),
      user_locale: query.locale, currency: query.currency },
  };
  const name = query.mode === 'journeys' ? 'trainjourneysearch' : 'traintimetablessearch';
  return { names: [name, 'trainlinesearch___' + name],
    args: { origin: query.origin, destination: query.destination, outbound_datetime: query.outboundDateTime } };
}

const hotelResults = z.object({ accommodations: z.array(z.object({
  name: z.string().min(1), location: z.object({ city_name: z.string().optional(), country_code: z.string().optional() }).nullish(),
  price: z.object({ book: z.number().nonnegative(), currency: z.string().regex(/^[A-Z]{3}$/) }).nullish(),
  url: z.string().optional(),
})) });
const stationTimes = z.object({
  origin: z.string(), destination: z.string(),
  departingDatetime: z.string().datetime({ offset: true }), arrivingDatetime: z.string().datetime({ offset: true }),
});
const journey = stationTimes.extend({
  legs: z.array(stationTimes).optional(), duration: z.string().optional(),
  carriers: z.array(z.union([z.string(), z.object({ name: z.string() })])).optional(),
  priceOptions: z.array(z.object({
    fareClass: z.string(), price: z.object({ amount: z.number().nonnegative(), currencyCode: z.string().regex(/^[A-Z]{3}$/) }),
  })).optional(),
});
const railResults = z.object({
  request: z.object({ passengers: z.object({ adult: z.number().int().positive() }).optional() }).optional(),
  results: z.object({ journeys: z.array(journey).optional(), outboundJourneys: z.array(journey).optional() }),
});
function bookingUrl(value?: string) {
  if (!value || !URL.canParse(value)) return undefined;
  const url = new URL(value);
  return url.protocol === 'https:' && !url.username && !url.password && /(^|\.)booking\.com$/i.test(url.hostname) ? value : undefined;
}

function displayResult(query: PartnerSearch, result: CallToolResult) {
  const texts = result.content.flatMap(block => block.type === 'text' ? [block.text] : []);
  const jsonBlocks: unknown[] = [];
  for (const text of texts) {
    try { jsonBlocks.push(JSON.parse(text)); } catch { /* Some tools supply a plain-text timetable. */ }
  }
  const base = { provider: query.kind === 'booking' ? 'Booking.com' : 'Trainline', checkedAt: new Date().toISOString() };
  if (result.isError) {
    if (query.kind === 'booking' && jsonBlocks.some(item => z.object({ type: z.literal('not_found') }).safeParse(item).success)) {
      return { ...base, offers: [], resultCount: 0 };
    }
    if (query.kind === 'trainline' && result.structuredContent?.error_code === 'INVALID_ARGUMENT'
      && texts.some(text => /^Error executing tool train(?:Timetables|Journey)Search: No journeys found\b/i.test(text))) {
      return { ...base, offers: [], resultCount: 0 };
    }
    throw new PartnerSearchError(502, '供应商未能完成查询。');
  }
  if (query.kind === 'booking') {
    for (const item of [result.structuredContent, ...jsonBlocks]) {
      const parsed = hotelResults.safeParse(item);
      if (!parsed.success) continue;
      return { ...base, resultCount: parsed.data.accommodations.length, offers: parsed.data.accommodations.slice(0, 5).map(hotel => ({
        name: hotel.name.slice(0, 180), city: hotel.location?.city_name, country: hotel.location?.country_code,
        displayPriceForStay: hotel.price ?? null, url: bookingUrl(hotel.url),
      })) };
    }
  } else {
    for (const item of [result.structuredContent, ...jsonBlocks]) {
      const parsed = railResults.safeParse(item);
      if (!parsed.success) continue;
      const list = query.mode === 'journeys' ? parsed.data.results.outboundJourneys : parsed.data.results.journeys;
      if (!list) continue;
      return { ...base, resultCount: list.length, pricedAdults: parsed.data.request?.passengers?.adult,
        offers: list.slice(0, 5).map(row => ({
          origin: row.origin, destination: row.destination, departure: row.departingDatetime, arrival: row.arrivingDatetime,
          duration: row.duration, legs: row.legs, carriers: row.carriers?.map(carrier => typeof carrier === 'string' ? carrier : carrier.name),
          fares: row.priceOptions?.map(fare => ({ fareClass: fare.fareClass, amount: fare.price.amount, currency: fare.price.currencyCode })),
        })),
      };
    }
    const lines = texts.filter(text => text.trim() && !/^[\s]*[\[{]/.test(text))
      .join('\n').replace(/https?:\/\/\S+/gi, '').replace(/<[^>]*>/g, '').trim();
    if (lines) return { ...base, timetableOrFares: lines.slice(0, 6500) };
    const results = result.structuredContent?.results;
    if (Array.isArray(results) && !results.length) return { ...base, resultCount: 0, offers: [] };
  }
  throw new PartnerSearchError(502, '供应商返回了尚未适配的结果格式。');
}

export async function searchPartner(query: PartnerSearch, signal: AbortSignal) {
  const { url, headers } = connection(query.kind);
  const client = new Client({ name: 'cems-travel-local-search', version: '0.1.0' });
  const request = toolRequest(query);
  try {
    await client.connect(new StreamableHTTPClientTransport(url, {
      requestInit: { headers, redirect: 'error' },
      fetch: (input, init) => {
        if (new URL(input instanceof Request ? input.url : input).origin !== url.origin) throw new Error('Unexpected supplier origin');
        return fetch(input, { ...init, redirect: 'error', signal: combineSignals(signal, init?.signal) });
      },
    }), { signal });
    const available = new Map<string, Tool>();
    const seen = new Set<string>();
    let cursor: string | undefined;
    do {
      const page = await client.listTools({ cursor }, { signal });
      for (const tool of page.tools) available.set(tool.name.toLowerCase(), tool);
      cursor = page.nextCursor;
      if (cursor && seen.has(cursor)) throw new Error('Duplicate cursor');
      if (cursor) seen.add(cursor);
    } while (cursor);
    const tool = request.names.map(name => available.get(name)).find(candidate => candidate !== undefined);
    if (!tool) throw new PartnerSearchError(503, '供应商账号尚未开放对应的只读查询工具。');
    const validator = new AjvJsonSchemaValidator();
    if (!validator.getValidator(tool.inputSchema)(request.args).valid) throw new PartnerSearchError(502, '供应商工具的查询参数需要核对。');
    const result = await client.callTool({ name: tool.name, arguments: request.args }, undefined, { signal });
    if (!result.isError && tool.outputSchema && (!result.structuredContent || !validator.getValidator(tool.outputSchema)(result.structuredContent).valid)) {
      throw new PartnerSearchError(502, '供应商响应与公布的格式不符。');
    }
    return displayResult(query, CallToolResultSchema.parse(result));
  } catch (error) {
    if (error instanceof PartnerSearchError) throw error;
    const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
    if (error instanceof UnauthorizedError || code === 401 || code === 403) throw new PartnerSearchError(503, '供应商未接受当前网站凭据或账号权限。');
    if (code === 429) throw new PartnerSearchError(429, '供应商查询过于频繁，请稍后重试。');
    throw new PartnerSearchError(502, signal.aborted ? '供应商查询已超时或取消。' : '供应商查询暂时无法完成。');
  } finally { await client.close(); }
}

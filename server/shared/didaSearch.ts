export type DidaSearch =
  | { kind: 'flight'; from: string; to: string; departureDate: string; returnDate?: string; adults: number; children?: number; currency?: string }
  | { kind: 'hotel'; city: string; country: string; countryCode: string; checkIn: string; checkOut: string; adults: number; currency?: string };

const location = (value: unknown): value is string => typeof value === 'string'
  && /^[\p{L}\p{M}\p{N} .,'’()-]{1,90}$/u.test(value) && Boolean(value.trim());
const date = (value: unknown): value is string => typeof value === 'string'
  && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value))
  && new Date(value).toISOString().slice(0, 10) === value;
const count = (value: unknown, minimum: number): value is number => typeof value === 'number'
  && Number.isInteger(value) && value >= minimum && value <= 9;

export function parseDidaSearch(value: unknown): DidaSearch {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('请给出 Dida 搜索条件');
  const args = value as Record<string, unknown>;
  const only = (keys: string[]) => Object.keys(args).every(key => keys.includes(key));
  if (args.kind === 'flight'
    && only(['kind', 'from', 'to', 'departureDate', 'returnDate', 'adults', 'children', 'currency'])
    && location(args.from) && location(args.to) && date(args.departureDate) && count(args.adults, 1)
    && (args.returnDate === undefined || date(args.returnDate) && args.returnDate >= args.departureDate)
    && (args.children === undefined || count(args.children, 0))
    && (args.currency === undefined || typeof args.currency === 'string' && /^[A-Z]{3}$/.test(args.currency))) {
    return { kind: 'flight', from: args.from.trim(), to: args.to.trim(), departureDate: args.departureDate,
      returnDate: args.returnDate, adults: args.adults, children: args.children, currency: args.currency };
  }
  if (args.kind === 'hotel'
    && only(['kind', 'city', 'country', 'countryCode', 'checkIn', 'checkOut', 'adults', 'currency'])
    && location(args.city) && location(args.country) && typeof args.countryCode === 'string' && /^[A-Z]{2}$/.test(args.countryCode)
    && date(args.checkIn) && date(args.checkOut) && count(args.adults, 1)
    && args.checkOut > args.checkIn && Date.parse(args.checkOut) - Date.parse(args.checkIn) <= 28 * 86400000
    && (args.currency === undefined || typeof args.currency === 'string' && /^[A-Z]{3}$/.test(args.currency))) {
    return { kind: 'hotel', city: args.city.trim(), country: args.country.trim(), countryCode: args.countryCode,
      checkIn: args.checkIn, checkOut: args.checkOut, adults: args.adults, currency: args.currency };
  }
  throw new Error('请检查地点、日期和人数。酒店查询按一间房、最多 28 晚。');
}

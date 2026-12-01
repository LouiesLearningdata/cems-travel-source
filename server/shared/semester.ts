import {parseSemesterPlace,type SemesterPlace} from './semesterPlaces.js'
/** Production semester brief. Drafts may be incomplete; unknown time and prices stay unknown. */
export const shareScopes = ['availability_summary', 'wishes', 'budget_ceiling', 'travel_preferences'] as const;
export type ShareScope = typeof shareScopes[number];
export type SemesterCurrency = 'EUR' | 'CHF' | 'GBP' | 'CNY' | 'USD';
export interface SemesterWish { id: string; destination: string; experience: string; priority: 'must' | 'want' | 'optional' | 'skip'; topRank: number | null; estimateMinor: number | null; rank?:number; location?:SemesterPlace }
export interface ProtectedPeriod { id: string; label: string; kind: 'study' | 'exam' | 'unavailable'; startDate: string; endDate: string }
export interface SemesterProfile {
  schemaVersion: 1; title: string; schoolName: string; campus: string; city: string; countryCode: string;
  timeZone: string; startDate: string; endDate: string; budgetMinor: number | null; reserveMinor: number;
  currency: SemesterCurrency; pace: 'relaxed' | 'balanced' | 'active'; interests: string[];
  calendarCoverage: 'unknown' | 'reviewed'; availabilityNote: string; protectedPeriods: ProtectedPeriod[];
  transport: 'public' | 'car' | 'either'; nightTravel: 'avoid' | 'allow' | 'ask'; room: 'private' | 'shared' | 'either';
  notes: string; wishes: SemesterWish[]; locations?:{city?:SemesterPlace;school?:SemesterPlace};
}
export interface SemesterShare { teamId: string; groupId: number; groupName: string; version: number; scopes: ShareScope[]; active: boolean }
export interface SemesterRecord { id: string; ownerId: string; version: number; status: 'draft' | 'ready'; data: SemesterProfile; calendarVersion: number; updatedAt: string; shares: SemesterShare[] }
export interface SemesterSummary { id: string; version: number; status: 'draft' | 'ready'; title: string; city: string; startDate: string; endDate: string; updatedAt: string }
export interface SemesterGroup { id: number; name: string }
export interface SharedSemester {
  semesterId: string; ownerId: string; version: number; title: string; city: string; timeZone: string; startDate: string; endDate: string;
  scopes: ShareScope[]; wishes?: SemesterWish[]; budgetCeiling?: { currency: SemesterCurrency; availableMinor: number | null };
  availability?: { coverage: 'unknown' | 'reviewed'; calendarVersion: number; protectedPeriods: { kind: ProtectedPeriod['kind']; startDate: string; endDate: string }[] };
  preferences?: { pace: SemesterProfile['pace']; interests: string[]; transport: SemesterProfile['transport']; nightTravel: SemesterProfile['nightTravel']; room: SemesterProfile['room'] };
}
export function newSemester(timeZone = 'UTC'): SemesterProfile {
  return { schemaVersion: 1, title: '', schoolName: '', campus: '', city: '', countryCode: '', timeZone, startDate: '', endDate: '', budgetMinor: null, reserveMinor: 0, currency: 'EUR', pace: 'balanced', interests: [], calendarCoverage: 'unknown', availabilityNote: '', protectedPeriods: [], transport: 'public', nightTravel: 'ask', room: 'either', notes: '', wishes: [] };
}
const dateValue = (value: string): number => {
  const instant = Date.parse(value + 'T12:00:00Z');
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(instant) && new Date(instant).toISOString().slice(0, 10) === value ? instant : NaN;
};
const money = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0 && Number(value) <= 100_000_000;
const uuid = (value: unknown) => typeof value === 'string' && /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(value);
function object(value: unknown): Record<string, unknown> { if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('INVALID_SEMESTER'); return value as Record<string, unknown>; }
export function parseSemester(value: unknown, submit = false): SemesterProfile {
  const data = object(value), template = newSemester();
  if (Object.keys(data).some(key => !Object.hasOwn(template, key) && key!=='locations') || Object.keys(template).some(key => !Object.hasOwn(data, key)) || data.schemaVersion !== 1) throw new Error('INVALID_SEMESTER');
  for (const [key, max] of Object.entries({ title: 120, schoolName: 160, campus: 160, city: 120, countryCode: 2, timeZone: 100, startDate: 10, endDate: 10, availabilityNote: 1000, notes: 2000 })) {
    if (typeof data[key] !== 'string' || data[key].length > max) throw new Error('INVALID_SEMESTER');
  }
  try { new Intl.DateTimeFormat('en', { timeZone: String(data.timeZone) }).format(); } catch { throw new Error('INVALID_TIME_ZONE'); }
  if (data.countryCode && !/^[A-Z]{2}$/.test(String(data.countryCode))) throw new Error('INVALID_COUNTRY');
  for (const key of ['startDate', 'endDate']) if (data[key] && !Number.isFinite(dateValue(String(data[key])))) throw new Error('INVALID_DATES');
  if (data.startDate && data.endDate && (data.endDate < data.startDate || dateValue(String(data.endDate)) - dateValue(String(data.startDate)) > 370 * 86400000)) throw new Error('INVALID_DATES');
  if (!(data.budgetMinor === null || money(data.budgetMinor)) || !money(data.reserveMinor) || (data.budgetMinor === null ? data.reserveMinor !== 0 : data.reserveMinor > Number(data.budgetMinor))) throw new Error('INVALID_BUDGET');
  for (const [key, values] of Object.entries({ currency: ['EUR','CHF','GBP','CNY','USD'], pace: ['relaxed','balanced','active'], calendarCoverage: ['unknown','reviewed'], transport: ['public','car','either'], nightTravel: ['avoid','allow','ask'], room: ['private','shared','either'] })) if (!values.includes(String(data[key]))) throw new Error('INVALID_SEMESTER');
  if (!Array.isArray(data.interests) || data.interests.length > 20 || data.interests.some(v => typeof v !== 'string' || !v.trim() || v.length > 80) || new Set(data.interests).size !== data.interests.length) throw new Error('INVALID_INTERESTS');
  if (!Array.isArray(data.wishes) || data.wishes.length > 50) throw new Error('INVALID_WISH');
  const ids = new Set<string>(), ranks = new Set<number>(), fullRanks=new Set<number>();
  for (const raw of data.wishes) {
    const w = object(raw);
    if (Object.keys(w).filter(key=>!['rank','location'].includes(key)).sort().join() !== ['id','destination','experience','priority','topRank','estimateMinor'].sort().join() || !uuid(w.id) || ids.has(String(w.id)) || typeof w.destination !== 'string' || !w.destination.trim() || w.destination.length > 160 || typeof w.experience !== 'string' || w.experience.length > 500 || !['must','want','optional','skip'].includes(String(w.priority)) || !(w.estimateMinor === null || money(w.estimateMinor)) || !(w.topRank === null || (Number.isInteger(w.topRank) && Number(w.topRank) >= 1 && Number(w.topRank) <= 3 && !ranks.has(Number(w.topRank)) && w.priority !== 'skip'))) throw new Error('INVALID_WISH');
    if(w.rank!==undefined) {if(!Number.isInteger(w.rank)||Number(w.rank)<1||Number(w.rank)>50||fullRanks.has(Number(w.rank)))throw new Error('INVALID_WISH');fullRanks.add(Number(w.rank))}
    if(w.location!==undefined)parseSemesterPlace(w.location)
    ids.add(String(w.id)); if (w.topRank !== null) ranks.add(Number(w.topRank));
  }
  if(data.locations!==undefined){const places=object(data.locations);if(Object.keys(places).some(key=>!['city','school'].includes(key)))throw new Error('INVALID_SEMESTER_PLACE');for(const place of Object.values(places))parseSemesterPlace(place)}
  if (!Array.isArray(data.protectedPeriods) || data.protectedPeriods.length > 100) throw new Error('INVALID_PROTECTED_PERIOD');
  const periods = new Set<string>();
  for (const raw of data.protectedPeriods) {
    const p = object(raw);
    if (Object.keys(p).sort().join() !== ['id','label','kind','startDate','endDate'].sort().join() || !uuid(p.id) || periods.has(String(p.id)) || typeof p.label !== 'string' || !p.label.trim() || p.label.length > 160 || !['study','exam','unavailable'].includes(String(p.kind)) || typeof p.startDate !== 'string' || typeof p.endDate !== 'string' || !Number.isFinite(dateValue(p.startDate)) || !Number.isFinite(dateValue(p.endDate)) || p.endDate < p.startDate || (data.startDate && p.startDate < String(data.startDate)) || (data.endDate && p.endDate > String(data.endDate))) throw new Error('INVALID_PROTECTED_PERIOD');
    periods.add(String(p.id));
  }
  if (submit && (![data.schoolName, data.city, data.countryCode, data.startDate, data.endDate].every(v => String(v).trim()) || data.budgetMinor === null || !data.wishes.some(w => object(w).priority !== 'skip'))) throw new Error('SEMESTER_INCOMPLETE');
  return JSON.parse(JSON.stringify(data)) as SemesterProfile;
}
export function amountToMinor(value: string): number | null {
  if (!value.trim()) return null;
  if (!/^\d+(?:\.\d{1,2})?$/.test(value.trim())) throw new Error('INVALID_BUDGET');
  const [whole, fraction = ''] = value.trim().split('.'), amount = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!money(amount)) throw new Error('INVALID_BUDGET'); return amount;
}
export function minorToAmount(value: number | null): string { return value === null ? '' : (value / 100).toFixed(2); }

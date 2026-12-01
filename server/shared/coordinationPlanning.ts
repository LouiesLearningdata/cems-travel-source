import { constraintConflicts, recommendationEvidence, type CoordinationContext, type CoordinationOption, type Participant, type Questionnaire } from './coordination.js';
import { datesBetween, kmBetween, localDate, validateItinerary, type Place, type PlanItem, type TripData, type WeatherReview } from './travel.js';

export type ReportLocale = 'zh-CN' | 'en-US';
const copy = (locale: ReportLocale, zh: string, en: string) => locale === 'en-US' ? en : zh;
const cell = (value: string) => value.replace(/[|\r\n]/g, ' ').slice(0, 1200);
export interface PersonalRecommendation { uid: string; placeId: string; reason: string; incrementalValue: string }
export interface ReportNarrative { summary: string; recommendations: PersonalRecommendation[] }
export interface ReportInstant { instantUtc: string; localDate: string; localTime: string; utcOffset: string }
export interface ReportAvailability {
  status: 'confirmed' | 'unconfirmed' | 'unknown' | 'invalid';
  timeZone: string; from: ReportInstant | null; to: ReportInstant | null;
}
export interface ReportParticipant {
  uid: string; displayName: string; role: Participant['role']; participation: Participant['participation'];
  currentQuestionnaire: (Omit<Questionnaire, 'earliestStart' | 'latestEnd'> & { dailyHours: { earliestStart: string; latestEnd: string; timeZone: string } }) | null;
  personalAvailability: ReportAvailability; history: Participant['history'];
}
/** A single projection supplies both factual tables and the model; stored offset strings never become local clocks. */
export function coordinationReportFacts(context: CoordinationContext, requestedTimeZone?: string): { version: number; timeZone: string; participants: ReportParticipant[] } {
  const timeZone = requestedTimeZone || context.options.find(o => o.id === context.decision.optionId)?.timeZone || context.options[0]?.timeZone || context.participants.find(p => p.availability)?.availability?.timeZone || 'UTC';
  const formatter = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', timeZoneName: 'longOffset' });
  const instant = (value: string): ReportInstant | null => {
    if (!/(Z|[+-]\d{2}:\d{2})$/.test(value) || !Number.isFinite(Date.parse(value))) return null;
    const date = new Date(value), parts = Object.fromEntries(formatter.formatToParts(date).map(p => [p.type, p.value]));
    return { instantUtc: date.toISOString(), localDate: `${parts.year}-${parts.month}-${parts.day}`, localTime: `${parts.hour}:${parts.minute}${parts.second === '00' ? '' : ':' + parts.second}`, utcOffset: parts.timeZoneName === 'GMT' ? 'UTC+00:00' : parts.timeZoneName!.replace('GMT', 'UTC') };
  };
  return { version: context.version, timeZone, participants: context.participants.map(person => {
    const available = person.availability, from = available ? instant(available.from) : null, to = available ? instant(available.to) : null;
    const status: ReportAvailability['status'] = !available ? 'unknown' : !from || !to || from.instantUtc >= to.instantUtc ? 'invalid' : available.confirmed ? 'confirmed' : 'unconfirmed';
    const q = person.questionnaire, currentQuestionnaire = q ? { pace: q.pace, budgetPerPerson: q.budgetPerPerson, currency: q.currency, diet: [...q.diet], interests: [...q.interests], hardConstraints: [...q.hardConstraints], note: q.note, dailyHours: { earliestStart: q.earliestStart, latestEnd: q.latestEnd, timeZone } } : null;
    return { uid: person.uid, displayName: person.displayName, role: person.role, participation: person.participation, currentQuestionnaire, personalAvailability: { status, timeZone, from: status === 'invalid' ? null : from, to: status === 'invalid' ? null : to }, history: structuredClone(person.history) };
  }) };
}
const reportInstant = (instant: ReportInstant) => `${instant.localDate} ${instant.localTime} ${instant.utcOffset}`;

/** The report distinguishes declared facts from historical evidence; it cannot confirm a visit. */
export function coordinationReport(context: CoordinationContext, places: Place[], locale: ReportLocale, narrative: ReportNarrative | null, generatedAt: string, timeZone?: string): string {
  const facts = coordinationReportFacts(context, timeZone);
  const lines = [copy(locale, '# 团队行前初步报告', '# Your group’s pre-trip report'), '', `${copy(locale, '输入版本', 'Input version')}: ${context.version} · ${generatedAt}`, '', copy(locale, '这是一份建议，不是已确认行程。当前问卷优先于历史推断；计划过不等于实际到访。', 'These are recommendations, ready for discussion. Current preferences take priority over historical inference. A planned trip does not establish a visit.'), '',
    copy(locale, '## 成员差异', '## Preferences to coordinate'), '', copy(locale, `每日活动时间来自本次问卷，按 ${facts.timeZone} 当地时间理解；跨日出行窗口单独列在下表。`, `Daily hours come from the current questionnaire and use local time in ${facts.timeZone}. Each person's travel window is listed separately below.`), '', copy(locale, '| 成员 | 节奏 | 每人预算上限 | 每日活动时间 | 饮食与硬约束 | 输入缺口 |', '| Member | Pace | Budget ceiling per person | Daily hours | Diet and hard constraints | Missing input |'), '| --- | --- | --- | --- | --- | --- |'];
  for (const person of context.participants) {
    const q = person.questionnaire;
    const missing = [!q ? copy(locale, '问卷', 'questionnaire') : '', !person.availability?.confirmed ? copy(locale, '确认空闲时间', 'confirmed availability') : '', !person.history.length ? copy(locale, '历史记录（可选）', 'history (optional)') : ''].filter(Boolean).join(', ') || '—';
    lines.push(`| ${cell(person.displayName)} | ${q ? copy(locale, ({ relaxed: '轻松', balanced: '均衡', active: '高强度' })[q.pace], q.pace) : '—'} | ${q?.budgetPerPerson === null || !q ? '—' : `${q.budgetPerPerson} ${q.currency}`} | ${q ? `${q.earliestStart}–${q.latestEnd}` : '—'} | ${cell(q ? [...q.diet, ...q.hardConstraints].join('; ') : '') || '—'} | ${missing} |`);
  }
  lines.push('', copy(locale, '## 本人声明的可出行窗口', '## Each person’s declared travel window'), '',
    copy(locale, `以下窗口已按 ${facts.timeZone} 换算；每个端点标出实际 UTC 偏移，以区分夏令时。精确时间以本表为准，Agent 文字只提供定性建议。本人声明空闲不等于已核对完整课表；未知或待确认不视为空闲。`, `Windows are converted to ${facts.timeZone}; each endpoint includes its actual UTC offset to distinguish daylight-saving changes. Use this table for exact times; Agent prose offers qualitative suggestions. Declared availability does not establish that the full timetable was checked. Unknown or unconfirmed input is not treated as free.`), '',
    copy(locale, '| 成员 | 参团状态 | 空闲确认 | 当地出行窗口 |', '| Member | Participation | Availability confirmation | Local travel window |'), '| --- | --- | --- | --- |');
  for (const person of facts.participants) {
    const available = person.personalAvailability;
    const status = ({ confirmed: copy(locale, '本人已确认', 'Confirmed by this person'), unconfirmed: copy(locale, '待本人确认', 'Awaiting confirmation'), unknown: copy(locale, '未知：尚未声明', 'Unknown: not declared'), invalid: copy(locale, '时间无效：请本人核对', 'Invalid time: review required') })[available.status];
    const participation = ({ confirmed: copy(locale, '已确认同行', 'Confirmed traveler'), interested: copy(locale, '有意向', 'Interested'), withdrawn: copy(locale, '已退出', 'Withdrawn') })[person.participation];
    lines.push(`| ${cell(person.displayName)} | ${participation} | ${status} | ${available.from && available.to ? `${reportInstant(available.from)} → ${reportInstant(available.to)}` : '—'} |`);
  }
  lines.push('', copy(locale, '## 每位成员的候选建议', '## Suggestions for each member'), '');
  for (const person of context.participants) {
    const evidence = recommendationEvidence(person), ownWishes = context.wishes.filter(w => w.uid === person.uid).sort((a, b) => a.rank - b.rank);
    lines.push(`### ${cell(person.displayName)}`, copy(locale, '本人兴趣', 'Declared interests') + ': ' + (person.questionnaire?.interests.map(cell).join(', ') || copy(locale, '尚未提供', 'not provided')));
    lines.push(copy(locale, '本人确认的实际到访', 'Self-confirmed visits') + ': ' + (evidence.visited.map(h => cell(h.placeName)).join(', ') || copy(locale, '没有可用证据，不推断已去过', 'no evidence available; no visits inferred')));
    lines.push(copy(locale, '本人本次优先级', 'Their current priorities') + ': ' + (ownWishes.map(w => `${w.rank}. ${cell(w.placeName || w.cityName)}${w.must ? copy(locale, '（必去）', ' (must-see)') : ''}`).join('; ') || copy(locale, '尚未选点', 'not submitted')));
    const recommendations = narrative?.recommendations.filter(r => r.uid === person.uid) || [];
    for (const recommendation of recommendations) {
      const place = places.find(p => p.id === recommendation.placeId);
      if (place) lines.push(`- ${cell(locale === 'en-US' ? place.localName || place.name : place.name)} — ${cell(recommendation.reason)} ${copy(locale, '新增体验', 'Added value')}: ${cell(recommendation.incrementalValue)} ([${copy(locale, '资料来源', 'source')}](${place.source.url})).`);
    }
    if (!recommendations.length) {
      const candidates = [...places].sort((a, b) => {
        const score = (p: Place) => ownWishes.some(w => w.placeName === p.name || w.placeName === p.localName) ? 100 : person.questionnaire?.interests.some(i => [...p.tags, p.category].some(tag => tag.toLowerCase().includes(i.toLowerCase()) || i.toLowerCase().includes(tag.toLowerCase()))) ? 10 : 0;
        return score(b) - score(a);
      }).filter(p => !evidence.visited.some(v => v.placeName === p.name || v.placeName === p.localName)).slice(0, 3);
      for (const place of candidates) lines.push(`- ${cell(locale === 'en-US' ? place.localName || place.name : place.name)} — ${copy(locale, '可作为尚未覆盖体验的候选；请本人确认是否感兴趣。', 'A possible experience gap to consider; ask this traveler whether it appeals.')} ([${copy(locale, '资料来源', 'source')}](${place.source.url})).`);
      if (!candidates.length) lines.push(copy(locale, '当前城市无现成景点资料，请手动补点；不自动补造推荐。', 'No prepared place material for this city. Add your own places to discuss.'));
    }
    lines.push('');
  }
  lines.push(copy(locale, '## 重合与待协商', '## Shared priorities and open decisions'), '');
  const priorities = new Map<string, Set<string>>();
  for (const wish of context.wishes) { const key = wish.placeName || wish.cityName; const supporters = priorities.get(key) || new Set<string>(); supporters.add(wish.uid); priorities.set(key, supporters); }
  for (const [name, supporters] of [...priorities].sort((a, b) => b[1].size - a[1].size)) lines.push(`- ${cell(name)}: ${supporters.size} ${copy(locale, '位成员表达兴趣', 'members expressed interest')}.`);
  lines.push(copy(locale, '未填写不计为赞成或反对。多数票不能覆盖个人预算、课表与其他已明确的硬约束。', 'Missing responses count as neither support nor opposition. Voting cannot override budget, class conflicts, or declared hard constraints.'));
  if (narrative?.summary) lines.push('', copy(locale, '## Agent 建议', '## Agent’s suggestions'), '', narrative.summary.slice(0, 8000));
  else lines.push('', copy(locale, '当前为基于已填资料的规则摘要；AI 文字建议暂不可用。', 'This is a rules-based summary of submitted inputs. AI narrative is currently unavailable.'));
  return lines.join('\n');
}

export interface RouteObservation { minutes: number | null; mode: string; sourceUrl: string; checkedAt: string; note: string }
export interface PlanDependencies {
  now: string;
  signal?: AbortSignal;
  route(from: { latitude: number; longitude: number }, to: { latitude: number; longitude: number }, departure: string, signal?: AbortSignal): Promise<RouteObservation>;
}
function minuteValue(value: string): number { if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) throw new Error('Invalid daily hours'); const [h, m] = value.split(':').map(Number); return h! * 60 + m!; }
function clock(value: number) { return `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`; }
/** Convert a destination-local time to an instant, rejecting a DST gap rather than moving it. */
export function zonedInstant(date: string, time: string, timeZone: string): string {
  const desired = Date.parse(`${date}T${time}:00Z`), formatter = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  if (!Number.isFinite(desired)) throw new Error('Invalid date');
  let candidate = desired;
  const numericParts = (instant: number) => Object.fromEntries(formatter.formatToParts(instant).map(p => [p.type, p.value]));
  for (let attempt = 0; attempt < 4; attempt++) {
    const p = numericParts(candidate), actual = Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}Z`);
    if (actual === desired) return new Date(candidate).toISOString();
    candidate += desired - actual;
  }
  throw new Error('This local time does not exist in the selected time zone');
}
export function decidedOption(context: CoordinationContext): CoordinationOption {
  const option = context.options.find(o => o.id === context.decision.optionId);
  if (context.decision.status !== 'decided' || !option) throw new Error('Finalize a group decision before generating a candidate');
  if (context.confirmedCount < 2) throw new Error('At least two confirmed participants are required');
  if (constraintConflicts(option, context.participants).length) throw new Error('The selected option conflicts with a participant’s hard constraints');
  return option;
}
export function tripForDecision(trip: TripData, context: CoordinationContext): TripData {
  const option = decidedOption(context);
  const city = option.cityName.trim().toLowerCase(), destination = option.countryCode === 'CH' ? 'swiss' : option.countryCode === 'ES' && ['barcelona', '巴塞罗那'].includes(city) ? 'barcelona' : option.countryCode === 'AT' && ['vienna', 'wien', '维也纳'].includes(city) ? 'vienna' : 'custom';
  const changingCity = destination !== trip.destination || (destination === 'custom' && (trip.customDestination?.city !== option.cityName || trip.customDestination.country !== option.countryCode));
  if (changingCity && (trip.itinerary.length || trip.stays.length)) throw new Error('Changing the destination requires reviewing the existing itinerary and accommodation first');
  const result: TripData = { ...structuredClone(trip), destination, startDate: localDate(new Date(option.startAt), option.timeZone), endDate: localDate(new Date(option.endAt), option.timeZone), timeZone: option.timeZone, travelerCount: context.confirmedCount, memberCountConfirmed: true, pace: option.pace, currency: option.currency as TripData['currency'], budget: option.budgetPerPerson === null ? null : option.budgetPerPerson * context.confirmedCount };
  if (destination === 'custom') result.customDestination = { city: option.cityName, country: option.countryCode, timeZone: option.timeZone, latitude: changingCity ? null : trip.customDestination?.latitude ?? null, longitude: changingCity ? null : trip.customDestination?.longitude ?? null };
  else delete result.customDestination;
  validateItinerary(result, result.itinerary);
  for (const stay of result.stays) if (stay.confirmed && (stay.checkIn < result.startDate || stay.checkOut > new Date(Date.parse(result.endDate + 'T12:00:00Z') + 86400000).toISOString().slice(0, 10))) throw new Error('The voted dates conflict with booked accommodation');
  return result;
}
function point(place: Place | PlanItem | null): { latitude: number; longitude: number } | null { return place && place.latitude !== null && place.longitude !== null ? { latitude: place.latitude, longitude: place.longitude } : null; }
function chosenPlaces(trip: TripData, option: CoordinationOption, places: Place[], now: string): Place[] {
  const unique = [...new Set(option.placeNames.map(n => n.trim()).filter(Boolean))];
  return unique.map((name, index) => places.find(p => p.name === name || p.localName === name || p.id === name) || { id: `manual-${option.id}-${index}`, destination: trip.destination, name, localName: name, region: option.cityName, base: option.cityName, description: '', tags: [], category: 'mixed', indoor: false, latitude: null, longitude: null, coordinateStatus: 'missing', durationMinutes: 90, durationBasis: 'Traveler-added place; 90-minute draft duration to review', seasons: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], weatherSensitive: false, source: { name: 'Traveler-added place', url: '', checkedAt: now, kind: 'traveler' }, photo: null, price: 'Unverified', opening: 'Unverified', transport: 'Unverified', photoSpots: [], status: 'researched_candidate', missing: ['Coordinates', 'Opening hours', 'Transport'] });
}
/** A single application seam: vote -> real observations -> preview; it never commits an itinerary. */
export async function coordinationPlan(trip: TripData, context: CoordinationContext, places: Place[], weather: WeatherReview, locale: ReportLocale, dependencies: PlanDependencies): Promise<{ data: TripData; warnings: string[] }> {
  dependencies.signal?.throwIfAborted();
  const option = decidedOption(context), data = tripForDecision(trip, context), dates = datesBetween(data.startDate, data.endDate), selected = chosenPlaces(data, option, places, dependencies.now);
  const warnings: string[] = [], items = structuredClone(data.itinerary.filter(i => i.locked)), remaining = selected.filter(p => !items.some(i => i.placeId === p.id));
  if (!selected.length) throw new Error('Choose places for the selected option before generating a candidate');
  const people = context.participants.filter(p => p.participation === 'confirmed');
  const start = Math.max(minuteValue(option.dailyStart), ...people.map(p => minuteValue(p.questionnaire?.earliestStart || option.dailyStart)));
  const end = Math.min(minuteValue(option.dailyEnd), ...people.map(p => minuteValue(p.questionnaire?.latestEnd || option.dailyEnd)));
  const observations = new Map<string, RouteObservation>();
  const boundMinute = (instant: string, roundUp: boolean) => {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: data.timeZone, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(instant)).map(p => [p.type, p.value]));
    return Number(parts.hour) * 60 + Number(parts.minute) + (roundUp && Number(parts.second) > 0 ? 1 : 0);
  };
  const dayBounds = (date: string) => ({ start: Math.max(start, date === dates[0] ? boundMinute(option.startAt, true) : 0), end: Math.min(end, date === dates.at(-1) ? boundMinute(option.endAt, false) : 1440) });
  for (const item of items) {
    const bounds = dayBounds(item.date), instant = Date.parse(zonedInstant(item.date, item.start, data.timeZone));
    if (minuteValue(item.start) < bounds.start || minuteValue(item.start) + item.durationMinutes > bounds.end || instant < Date.parse(option.startAt) || instant + item.durationMinutes * 60000 > Date.parse(option.endAt)) throw new Error('A locked activity conflicts with the group’s available time. Review it without silently moving it.');
  }
  const orderedDates = [...dates].sort((a, b) => {
    const rainfall = (date: string) => { const day = weather.days.find(d => d.date === date); return day?.kind === 'forecast' && day.rain !== null ? day.rain : null; };
    const ra = rainfall(a), rb = rainfall(b); return ra !== null && rb !== null ? ra - rb : a.localeCompare(b);
  });
  for (const date of orderedDates) {
    dependencies.signal?.throwIfAborted();
    const bounds = dayBounds(date);
    if (bounds.start >= bounds.end) continue;
    const month = Number(date.slice(5, 7)), daily = items.filter(i => i.date === date).sort((a, b) => a.start.localeCompare(b.start));
    let cursor = Math.max(bounds.start, ...daily.map(i => minuteValue(i.start) + i.durationMinutes)), previous: Place | PlanItem | null = daily.at(-1) || null;
    const stay = data.stays.find(s => s.confirmed && s.checkIn <= date && s.checkOut > date);
    let origin = point(previous) || (stay?.latitude !== null && stay?.latitude !== undefined && stay.longitude !== null ? { latitude: stay.latitude, longitude: stay.longitude } : null);
    const forecast = weather.days.find(d => d.date === date), rainy = forecast?.kind === 'forecast' && forecast.rain !== null && forecast.rain > 5;
    const limit = data.pace === 'relaxed' ? 2 : data.pace === 'active' ? 4 : 3;
    while (remaining.length && daily.length < limit) {
      dependencies.signal?.throwIfAborted();
      const eligible = remaining.filter(p => p.seasons.includes(month)).sort((a, b) => {
        const score = (p: Place) => (!p.indoor && p.weatherSensitive ? rainy ? 10000 : forecast?.kind === 'forecast' && forecast.rain !== null ? -5000 : 0 : 0) + (origin && point(p) ? kmBetween(origin, point(p)!) : 0);
        return score(a) - score(b);
      });
      let accepted = false;
      for (const place of eligible) {
        dependencies.signal?.throwIfAborted();
        const target = point(place);
        let route: RouteObservation = { minutes: null, mode: copy(locale, '待核实', 'Unverified'), sourceUrl: '', checkedAt: dependencies.now, note: copy(locale, '没有可用路线结果；45分钟仅为待核对缓冲。', 'No route observation; 45 minutes is a planning buffer to verify.') };
        if (origin && target) {
          const key = `${origin.latitude},${origin.longitude}:${target.latitude},${target.longitude}:${date}:${cursor}`;
          let observation = observations.get(key);
          if (!observation) { observation = await dependencies.route(origin, target, zonedInstant(date, clock(cursor), data.timeZone), dependencies.signal); dependencies.signal?.throwIfAborted(); observations.set(key, observation); }
          route = observation;
        }
        const transfer = previous || stay ? route.minutes ?? 45 : 0;
        const itemStart = cursor + transfer;
        if (itemStart + place.durationMinutes > bounds.end) continue;
        const candidate: PlanItem = { id: `coord-${option.id}-${place.id}-${date}`, placeId: place.id, name: locale === 'en-US' ? place.localName || place.name : place.name, date, start: clock(itemStart), durationMinutes: place.durationMinutes, latitude: place.latitude, longitude: place.longitude, locked: false, note: '', reason: copy(locale, '来自团队已选方案；结合季节、可用预报与路线观察的候选。', 'From the group’s selected option, considering season, available forecasts and route observations.'), source: place.source, transport: { mode: route.mode, minutes: route.minutes, checkedAt: route.checkedAt, basis: route.note + (route.sourceUrl ? ` ${route.sourceUrl}` : '') } };
        if (!target) warnings.push(`${candidate.name}: ${copy(locale, '缺少坐标，交通和天气适配仍需人工核对。', 'Coordinates missing; transport and weather suitability need manual review.')}`);
        items.push(candidate); daily.push(candidate); remaining.splice(remaining.indexOf(place), 1); previous = candidate; origin = point(candidate); cursor = itemStart + place.durationMinutes + 30; accepted = true;
        break;
      }
      if (!accepted) break;
    }
  }
  if (remaining.length) warnings.push(copy(locale, '未能安排的地点：', 'Places that did not fit: ') + remaining.map(p => p.name).join(', '));
  if (items.some(i => i.transport.minutes === null)) warnings.push(copy(locale, '部分交通没有核实用时，候选不代表可执行班次。', 'Some journeys have no verified duration. This candidate does not confirm transport departures.'));
  if (weather.days.some(d => d.kind !== 'forecast')) warnings.push(copy(locale, '部分日期只有气候参考或无天气信息，未将其当作当天预报排序。', 'Some dates have only climate reference or missing weather; these were not treated as daily forecasts.'));
  validateItinerary(data, items);
  data.candidate = items.sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
  data.candidateReason = [copy(locale, '团队共识方案的待确认候选；请核对交通、营业与个人约束。', 'A candidate based on the group decision. Review transport, opening hours and personal constraints before confirming.'), ...warnings].join('\n');
  return { data, warnings };
}

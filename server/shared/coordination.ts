/** Team coordination contracts. Identity, time, tallies and permissions are checked by PostgreSQL. */
export type Participation = 'interested' | 'confirmed' | 'withdrawn';
export type Pace = 'relaxed' | 'balanced' | 'active';
export interface Questionnaire {
  pace: Pace; budgetPerPerson: number | null; currency: string;
  earliestStart: string; latestEnd: string; diet: string[]; interests: string[];
  hardConstraints: string[]; note: string;
}
export interface VisitEvidence {
  id: string; cityName: string; placeName: string; visitedOn: string;
  confirmedVisited: boolean; liked: boolean | null; note: string;
}
export interface Participant {
  uid: string; displayName: string; avatarUrl: string; role: 'captain' | 'editor' | 'viewer';
  participation: Participation; questionnaire: Questionnaire | null; history: VisitEvidence[];
  availability: { from: string; to: string; timeZone: string; confirmed: boolean } | null;
}
export interface Wish {
  id: string; uid: string; cityName: string; countryCode: string; placeName: string;
  catalogId?: string;
  rank: number; must: boolean; note: string; source: 'catalog' | 'manual';
}
export interface CoordinationOption {
  id: string; title: string; cityName: string; countryCode: string;
  startAt: string; endAt: string; timeZone: string; placeNames: string[];
  budgetPerPerson: number | null; currency: string; pace: Pace;
  dailyStart: string; dailyEnd: string; satisfiedConstraints: string[];
  source: 'catalog' | 'manual'; note: string;
}
export type Option = CoordinationOption;
export interface Ballot { uid: string; optionId: string }
export interface Decision {
  status: 'collecting' | 'voting' | 'tied' | 'decided'; deadline: string | null;
  optionId: string | null; tiedOptionIds: string[];
  tally: { optionId: string; votes: number }[]; reason: string;
}
export interface JoinRequest { uid: string; displayName: string; note: string; status: 'pending' | 'approved' | 'rejected'; requestedAt: string }
export interface AvailabilityResult {
  uid: string; status: 'unknown' | 'busy' | 'free';
  busy: { startAt: string; endAt: string }[];
}
export interface CoordinationContext {
  tripId: string; version: number; captainUid: string; groupId: number | null; viewerUid: string;
  participants: Participant[]; wishes: Wish[]; options: CoordinationOption[]; ballots: Ballot[];
  decision: Decision; departure: 'planning' | 'departed' | 'completed';
  confirmedCount: number; minimumParticipants: 2; formalReady: boolean; canDepart: boolean;
  joinRequests: JoinRequest[]; report: string; reportUpdatedAt: string | null; reportStale: boolean;
}
export type CoordinationCommand = 'enable' | 'save_questionnaire' | 'save_availability' | 'save_history'
  | 'save_wish' | 'remove_wish' | 'save_option' | 'remove_option' | 'confirm_participation'
  | 'open_vote' | 'cast_vote' | 'close_vote' | 'resolve_tie' | 'depart' | 'complete'
  | 'request_join' | 'review_join' | 'save_report' | 'save_candidate' | 'reopen_collection';
export interface MyTravelContext {
  questionnaire: Questionnaire | null; history: VisitEvidence[];
  /** These are past plans, never proof that the user actually visited. */
  planned: { tripId: string; title: string; endDate: string; places: string[] }[];
}

export interface DiscoveryWindow {
  id: string; uid: string; displayName: string; avatarUrl: string;
  cityName: string; countryCode: string; startAt: string; endAt: string; timeZone: string;
  active: boolean; version: number;
  /** Only present for the owner; other users see these through a mutual Encounter. */
  details?: { itinerary: string; contact: string };
}
export interface Encounter {
  id: string; fromWindowId: string; toWindowId: string; requesterUid: string;
  status: 'pending' | 'accepted' | 'declined' | 'cancelled' | 'invalidated';
  message: string; activity: 'coffee' | 'meal' | 'chat';
  from: DiscoveryWindow; to: DiscoveryWindow;
  overlapStart: string; overlapEnd: string;
  details?: { from: { itinerary: string; contact: string }; to: { itinerary: string; contact: string } };
}
export interface DiscoveryContext { viewerUid: string; windows: DiscoveryWindow[]; encounters: Encounter[] }
export type DiscoveryCommand = 'save_window' | 'close_window' | 'request_encounter' | 'respond_encounter';

export const EUROPE_COUNTRY_CODES = new Set('AL AD AT BY BE BA BG HR CY CZ DK EE FI FR DE GR HU IS IE IT XK LV LI LT LU MT MD MC ME NL MK NO PL PT RO RU SM RS SK SI ES SE CH TR UA GB VA'.split(' '));
export function cityKey(cityName: string, countryCode: string): string {
  return countryCode.toUpperCase() + ':' + cityName.normalize('NFKC').trim().toLocaleLowerCase().replace(/\s+/gu, ' ');
}
function validInstant(value: string): boolean { return /(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value)); }
export function overlap(a: Pick<DiscoveryWindow, 'startAt' | 'endAt'>, b: Pick<DiscoveryWindow, 'startAt' | 'endAt'>): { startAt: string; endAt: string } | null {
  if (![a.startAt, a.endAt, b.startAt, b.endAt].every(validInstant)) return null;
  const start = Math.max(Date.parse(a.startAt), Date.parse(b.startAt)), end = Math.min(Date.parse(a.endAt), Date.parse(b.endAt));
  return start < end ? { startAt: new Date(start).toISOString(), endAt: new Date(end).toISOString() } : null;
}
export function constraintConflicts(option: CoordinationOption, people: Participant[]): { uid: string; reason: string }[] {
  const result: { uid: string; reason: string }[] = [];
  for (const person of people.filter(p => p.participation === 'confirmed')) {
    const q = person.questionnaire;
    if (!q) { result.push({ uid: person.uid, reason: 'questionnaire_missing' }); continue; }
    if (q.budgetPerPerson !== null && (option.budgetPerPerson === null || option.currency !== q.currency || option.budgetPerPerson > q.budgetPerPerson)) result.push({ uid: person.uid, reason: 'budget' });
    if (option.dailyStart < q.earliestStart || option.dailyEnd > q.latestEnd) result.push({ uid: person.uid, reason: 'daily_hours' });
    const available = person.availability;
    if (available?.confirmed && (!validInstant(available.from) || !validInstant(available.to) || Date.parse(available.from) > Date.parse(option.startAt) || Date.parse(available.to) < Date.parse(option.endAt))) result.push({ uid: person.uid, reason: 'availability_window' });
    for (const constraint of [...q.diet, ...q.hardConstraints]) if (!option.satisfiedConstraints.includes(constraint)) result.push({ uid: person.uid, reason: constraint });
  }
  return result;
}
export function tallyDecision(options: CoordinationOption[], people: Participant[], ballots: Ballot[]): Pick<Decision, 'status' | 'optionId' | 'tiedOptionIds' | 'tally'> {
  const eligible = new Set(people.filter(p => p.participation === 'confirmed').map(p => p.uid));
  const validOptions = new Set(options.map(o => o.id)), seen = new Set<string>();
  const counts = new Map(options.map(o => [o.id, 0]));
  for (const ballot of ballots) if (eligible.has(ballot.uid) && validOptions.has(ballot.optionId) && !seen.has(ballot.uid)) { seen.add(ballot.uid); counts.set(ballot.optionId, (counts.get(ballot.optionId) || 0) + 1); }
  const tally = [...counts].map(([optionId, votes]) => ({ optionId, votes })), max = Math.max(0, ...tally.map(t => t.votes));
  const winners = max ? tally.filter(t => t.votes === max).map(t => t.optionId) : [];
  return { status: winners.length === 1 ? 'decided' : winners.length > 1 ? 'tied' : 'collecting', optionId: winners.length === 1 ? winners[0]! : null, tiedOptionIds: winners.length > 1 ? winners : [], tally };
}
/** Historical evidence only helps fill gaps. It never overrides this trip's questionnaire. */
export function recommendationEvidence(person: Participant): { questionnaire: Questionnaire | null; visited: VisitEvidence[]; likedPlaces: string[] } {
  const visited = person.history.filter(h => h.confirmedVisited);
  return { questionnaire: person.questionnaire, visited, likedPlaces: visited.filter(h => h.liked === true).map(h => h.placeName) };
}
export function canDepart(context: Pick<CoordinationContext, 'participants' | 'decision' | 'options' | 'departure' | 'captainUid' | 'formalReady'>): boolean {
  const people = context.participants.filter(p => p.participation === 'confirmed');
  const option = context.options.find(o => o.id === context.decision.optionId);
  return context.formalReady && context.departure === 'planning' && people.length >= 2 && people.some(p => p.uid === context.captainUid) && context.decision.status === 'decided' && !!option && constraintConflicts(option, people).length === 0;
}

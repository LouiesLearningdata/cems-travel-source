import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { z } from 'zod';
import { airportByCode, airportIndex, exchangeCities, type IndexedAirport } from '../../shared/exchangeCatalog.js';
import { exchangeSchools } from '../../shared/exchangeSchools.js';
import { kmBetween, localDate } from '../../shared/travel.js';
import type { DidaSearch } from '../../shared/didaSearch.js';
import { combineSignals } from '../utils/abort.js';
import { callDidaSearch, withDidaClient, type DidaStore } from './oauth.js';
import { publicCity } from '../onboarding/agent.js';

const iata = z.string().regex(/^[A-Z]{3}$/);
const place = z.object({ airportCode: iata.or(z.literal('')).optional(), airportName: z.string().optional(), cityCode: iata, cityName: z.string() });
const airportMatches = z.object({ airports: z.array(place.extend({ children: z.array(place).optional() })) });
const segment = z.object({
  depAirportName: z.string(), arrAirportName: z.string(), depTime: z.string(), arrTime: z.string(),
  flightNumber: z.string(), carrier: z.string().optional(),
});
const flightList = z.object({ routings: z.array(z.object({
  fromDuration: z.number().nonnegative().optional(), retDuration: z.number().nonnegative().optional(),
  fromSegments: z.array(segment).min(1), retSegments: z.array(segment).nullish(),
  priceInfo: z.object({ currency: z.string().regex(/^[A-Z]{3}$/), avgPrice: z.number().positive() }).nullish(),
})) });
const hotelList = z.object({ hotelInformationList: z.array(z.object({
  name: z.string(), nameEn: z.string().nullish(), address: z.string().nullish(), areaCode: z.string().nullish(),
  starRating: z.number().nullish(), latitude: z.number().nullish(), longitude: z.number().nullish(),
  price: z.object({ hasPrice: z.boolean().optional(), lowestPrice: z.number().positive().nullish(),
    currency: z.string().regex(/^[A-Z]{3}$/).nullish() }).nullish(),
})) });
const plain = (value: string, max = 120) => value.replace(/<[^>]*>/g, '').replace(/[\r\n\t]/g, ' ').trim().slice(0, max);

export class DidaSearchInputError extends Error {}

/** Dida's airport search only understands Chinese names, pinyin and codes, so English city names go through our own airport list. */
const airportWord = /机场|airport/i;
const eurozone = new Set(['AT', 'BE', 'CY', 'DE', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PT', 'SI', 'SK']);
/** The currency a student in that country thinks in, limited to what the app's rate source supports. */
export function localCurrency(countryCode: string | undefined) {
  if (countryCode === 'CH' || countryCode === 'LI') return 'CHF';
  if (countryCode === 'GB') return 'GBP';
  if (countryCode === 'US') return 'USD';
  return 'EUR';
}
/**
 * Major airports within 150 km of a city, those in the city's own country first (students in St. Gallen fly from
 * Zurich, not from Friedrichshafen across the border). The country is taken from the nearest scheduled airport.
 * Falls back to the nearest scheduled airport within 60 km.
 */
export function nearbyMajorAirports(point: { latitude: number; longitude: number }): (IndexedAirport & { km: number })[] {
  const ranked = airportIndex.map(airport => ({ ...airport, km: Math.round(kmBetween(point, airport)) })).sort((a, b) => a.km - b.km);
  const country = ranked[0]?.country;
  const major = ranked.filter(item => item.large && item.km <= 150)
    .sort((a, b) => Number(b.country === country) - Number(a.country === country) || a.km - b.km);
  if (major.length) return major.slice(0, 2);
  return ranked.filter(item => item.km <= 60).slice(0, 1);
}
/** Hotel addresses come partly in Chinese; keep the street parts and add the city in the user's words. */
export function hotelAddress(address: string, city: string, country: string) {
  const latin = address.split(/[,，]/).map(part => part.trim()).filter(part => part && !/[㐀-鿿]/.test(part));
  return plain([...latin, city, country].filter((part, index, all) => all.findIndex(other => other.toLowerCase() === part.toLowerCase()) === index).join(', '), 160);
}

type Resolved = { code: string; useCity: boolean; label: string; nearestTo?: string; km?: number; countryCode?: string };
const nameToCode = new Map<string, string>();
function remember(data: z.infer<typeof airportMatches>) {
  for (const item of data.airports) for (const child of [item, ...item.children ?? []])
    if (child.airportCode && child.airportName) nameToCode.set(child.airportName, child.airportCode);
}

async function cityOf(client: Client, code: string, signal: AbortSignal) {
  const data = airportMatches.parse(await callDidaSearch(client, 'flight', 'searchAirports', { keyword: code }, signal));
  remember(data);
  const city = data.airports.find(item => item.cityCode === code || item.airportCode === code || item.children?.some(child => child.airportCode === code));
  if (!city) return null;
  const airports = [city, ...city.children ?? []].filter(item => item.airportCode && airportWord.test(item.airportName ?? ''));
  return { cityCode: city.cityCode, airportCount: new Set(airports.map(item => item.airportCode)).size };
}

const fold = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z]/g, '');
/** CEMS school cities and catalogued cities, so small exchange towns resolve without a map lookup. */
export function knownCity(name: string) {
  const key = fold(name);
  const school = exchangeSchools.find(item => fold(item.city) === key);
  if (school) return { latitude: school.latitude, longitude: school.longitude };
  const city = exchangeCities.find(item => fold(item.name) === key);
  return city ? { latitude: city.latitude, longitude: city.longitude } : null;
}
/** Up to two places to search from or to, best first. */
async function resolveLocation(client: Client, keyword: string, signal: AbortSignal): Promise<Resolved[]> {
  const code = keyword.toUpperCase();
  if (/^[A-Z]{3}$/.test(code)) {
    const city = await cityOf(client, code, signal);
    if (!city) throw new DidaSearchInputError('Dida has no airport or city with the code ' + code + '.');
    const known = airportByCode.get(code);
    return [{ code, useCity: city.cityCode === code && city.airportCount > 1, label: known ? known.city + ' (' + code + ')' : code, countryCode: known?.country }];
  }
  // Chinese names and pinyin work in Dida directly.
  if (/[㐀-鿿]/.test(keyword)) {
    const data = airportMatches.parse(await callDidaSearch(client, 'flight', 'searchAirports', { keyword }, signal));
    remember(data);
    const cities = [...new Set(data.airports.map(item => item.cityCode))];
    if (cities.length === 1) return resolveLocation(client, cities[0]!, signal);
  }
  const point = knownCity(keyword) ?? await publicCity(keyword, signal).then(found => found && { latitude: found.lat, longitude: found.lon }).catch(() => null);
  const found: Resolved[] = [];
  for (const airport of point ? nearbyMajorAirports(point) : []) {
    const city = await cityOf(client, airport.code, signal);
    if (!city) continue;
    const useCity = city.airportCount > 1;
    found.push({ code: useCity ? city.cityCode : airport.code, useCity, countryCode: airport.country,
      label: useCity ? keyword + ' (all airports, ' + city.cityCode + ')' : keyword + ' (' + airport.code + ')',
      ...(airport.km > 25 ? { nearestTo: keyword, km: airport.km, label: airport.city + ' (' + airport.code + ')' } : {}) });
  }
  if (!found.length) throw new DidaSearchInputError('Could not find an airport near “' + keyword + '”. Try the airport code, e.g. ZRH.');
  return found;
}

async function codeFor(client: Client, name: string, signal: AbortSignal) {
  if (!nameToCode.has(name)) {
    const data = await callDidaSearch(client, 'flight', 'searchAirports', { keyword: name }, signal).then(value => airportMatches.parse(value)).catch(() => null);
    if (data) remember(data);
  }
  return nameToCode.get(name) ?? null;
}
async function displaySegments(client: Client, values: z.infer<typeof segment>[], signal: AbortSignal) {
  return Promise.all(values.map(async item => ({
    from: await codeFor(client, item.depAirportName, signal), to: await codeFor(client, item.arrAirportName, signal),
    departure: plain(item.depTime, 20), arrival: plain(item.arrTime, 20),
    flight: plain(item.flightNumber, 15), airline: plain(item.carrier ?? '', 3),
  })));
}

const rates = new Map<string, { rate: number; asOf: string; until: number }>();
async function rate(base: string, quote: string, signal: AbortSignal) {
  const key = base + quote, saved = rates.get(key);
  if (saved && saved.until > Date.now()) return saved;
  const response = await fetch(`https://api.frankfurter.dev/v2/providers/ecb/rate/${base.toLowerCase()}/${quote.toLowerCase()}`, { signal: combineSignals(signal, AbortSignal.timeout(10000)) });
  if (!response.ok) throw new Error('rate unavailable');
  const data = z.object({ rate: z.number().positive(), date: z.string() }).parse(await response.json());
  const value = { rate: data.rate, asOf: data.date, until: Date.now() + 6 * 3600000 };
  rates.set(key, value);
  return value;
}
const money = (value: number) => Math.round(value * 100) / 100;

export async function searchDida(query: DidaSearch, store: DidaStore, signal: AbortSignal) {
  const startDate = query.kind === 'flight' ? query.departureDate : query.checkIn;
  if (startDate < localDate(new Date(), 'Europe/Zurich')) throw new DidaSearchInputError('Use today or a future date.');
  if (query.kind === 'flight') return withDidaClient('flight', store, signal, async client => {
    const origins = await resolveLocation(client, query.from, signal);
    const destinations = await resolveLocation(client, query.to, signal);
    const currency = query.currency ?? localCurrency(origins[0]!.countryCode);
    // Try the best airport pair first; the next nearby airport only when it has no flights.
    let from = origins[0]!, to = destinations[0]!, list: z.infer<typeof flightList>['routings'] = [];
    search: for (const origin of origins) for (const destination of destinations) {
      [from, to] = [origin, destination];
      list = flightList.parse(await callDidaSearch(client, 'flight', 'searchFlightsList', {
        [from.useCity ? 'fromCity' : 'fromAirport']: from.code, [to.useCity ? 'toCity' : 'toAirport']: to.code,
        fromDate: query.departureDate, adultNumber: query.adults, childNumber: query.children ?? 0, cabinGrade: 'ECONOMY', currency,
        ...(query.returnDate ? { tripType: 'ROUND_TRIP', retDate: query.returnDate } : { tripType: 'ONE_WAY' }),
      }, signal)).routings;
      if (list.length) break search;
    }
    const offers = [];
    for (const offer of list.slice(0, 5)) offers.push({
      outbound: await displaySegments(client, offer.fromSegments, signal), minutes: offer.fromDuration ?? null,
      ...(offer.retSegments?.length ? { return: await displaySegments(client, offer.retSegments, signal), returnMinutes: offer.retDuration ?? null } : {}),
      pricePerTravellerIncludingTax: offer.priceInfo ? { amount: offer.priceInfo.avgPrice, currency: offer.priceInfo.currency } : null,
    });
    return {
      provider: 'Dida Flight', environment: 'staging', checkedAt: new Date().toISOString(), query,
      route: { from, to }, resultCount: list.length, offers,
      note: 'Airports are IATA codes and airlines are carrier codes; write their usual names in the user’s language.',
    };
  });
  return withDidaClient('hotel', store, signal, async client => {
    const nights = (Date.parse(query.checkOut) - Date.parse(query.checkIn)) / 86400000;
    const currency = query.currency ?? localCurrency(query.countryCode);
    const list = hotelList.parse(await callDidaSearch(client, 'hotel', 'searchHotels', {
      originQuery: 'Hotel search: ' + query.city + ', ' + query.country + ', check-in ' + query.checkIn + ', check-out ' + query.checkOut + ', ' + query.adults + ' adult(s), one room.',
      place: query.city + ' ' + query.country, placeType: '城市', size: 5,
      checkInParam: { checkInDate: query.checkIn, stayNights: nights, adultCount: query.adults },
    }, signal)).hotelInformationList;
    const matches = list.filter(hotel => hotel.areaCode?.toUpperCase() === query.countryCode);
    const quoted = [...new Set(matches.map(hotel => hotel.price?.hasPrice ? hotel.price.currency : null).filter((value): value is string => Boolean(value)))];
    const conversions = new Map<string, Awaited<ReturnType<typeof rate>> | null>();
    for (const base of quoted) conversions.set(base, base === currency ? { rate: 1, asOf: '', until: 0 } : await rate(base, currency, signal).catch(() => null));
    return {
      provider: 'Dida Hotel', environment: 'staging', checkedAt: new Date().toISOString(), query,
      resultCount: matches.length, excludedLocationCount: list.length - matches.length,
      offers: matches.map(hotel => {
        const price = hotel.price?.hasPrice && hotel.price.lowestPrice && hotel.price.currency ? hotel.price : null;
        const conversion = price ? conversions.get(price.currency!) : null;
        return {
          name: plain(hotel.nameEn || hotel.name), stars: hotel.starRating ?? null,
          address: hotelAddress(hotel.address ?? '', query.city, query.country),
          ...(hotel.latitude && hotel.longitude ? { map: `https://www.google.com/maps/search/?api=1&query=${hotel.latitude},${hotel.longitude}` } : {}),
          quote: !price ? null : conversion
            ? { perNight: money(price.lowestPrice! * conversion.rate), total: money(price.lowestPrice! * nights * conversion.rate), currency, nights,
              ...(price.currency !== currency ? { convertedFrom: { perNight: price.lowestPrice, currency: price.currency, ecbRateDate: conversion.asOf } } : {}) }
            : { perNight: price.lowestPrice, total: money(price.lowestPrice! * nights), currency: price.currency, nights },
        };
      }),
      note: 'Prices are the lowest room rate Dida returned; converted amounts use the ECB reference rate and may differ from the final charge.',
    };
  });
}

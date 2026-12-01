import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { airportCityZh, exchangeBaseExample, flightPath, flightReferences, knowledgePlaces, matchingPlace, monthsIn, preferredAirports, seasonFor } from '../src/exchange/model.ts'
import { referenceAirportTransfers, referenceRailRoutes } from '../../server/shared/exchangeRailReferences.ts'

test('St. Gallen defaults to Zurich and separates Nordic flight bands from airport access', () => {
  const [airport] = preferredAirports(exchangeBaseExample)
  assert.equal(airport.code, 'ZRH')
  const flights = new Map(flightReferences(airport).map(flight => [flight.to, flight]))
  assert.equal(flights.get('TOS').tier, 'long_flight')
  assert.equal(flights.get('KEF').tier, 'long_flight')
  assert.equal(flights.get('OSL').tier, 'short_flight')
  assert.equal(flights.get('ARN').tier, 'short_flight')
  assert.equal(flights.get('CPH').tier, 'short_flight')
  const base = { ...exchangeBaseExample, timeZone: 'Europe/Zurich' }
  assert.equal(referenceAirportTransfers(base, 'CH').find(option => option.airport.code === 'ZRH')?.access.minutes, 55)
  assert.ok(referenceRailRoutes(base, 'CH').some(({ city }) => city.name === 'Lucerne'))
  const path = flightPath(airport, flights.get('TOS').airport)
  assert.ok(Math.abs(path.at(-1).latitude - flights.get('TOS').airport.latitude) < 1e-6)
})

test('season window parsing handles partial and cross-year months without treating empty data as green', async () => {
  assert.deepEqual([...monthsIn('3月下旬-5月中旬')], [3, 4, 5])
  assert.deepEqual([...monthsIn('11月-次年2月')], [1, 2, 11, 12])
  assert.deepEqual([...monthsIn('')], [])
  const rows = JSON.parse(await readFile(new URL('../public/data/travel/destinations.json', import.meta.url)))
  const cities = knowledgePlaces(rows)
  const vienna = matchingPlace('Vienna', cities, 'AT')
  assert.equal(seasonFor(vienna, rows, 11).status, 'best')
  const venice = matchingPlace('威尼斯', cities, 'IT')
  assert.equal(seasonFor(venice, rows, 11).status, 'caution')
})

test('airport choices only include airports with published routes and keep Chinese city names', () => {
  const airports = preferredAirports(exchangeBaseExample)
  assert.deepEqual(airports.map(airport => airport.code), ['ZRH'])
  const flights = new Map(flightReferences(airports[0]).map(flight => [flight.to, flight]))
  assert.equal(flights.get('CPH').zh, '哥本哈根')
  assert.equal(airportCityZh(airports[0]), '苏黎世')
})

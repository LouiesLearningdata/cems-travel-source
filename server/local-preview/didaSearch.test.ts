import assert from 'node:assert/strict'
import test from 'node:test'
import { parseDidaSearch } from '../shared/didaSearch.js'
import { hotelAddress, knownCity, localCurrency, nearbyMajorAirports } from '../src/dida/search.js'

test('city names become the airports students actually use', () => {
  const stGallen = knownCity('St. Gallen')!
  assert.equal(nearbyMajorAirports(stGallen)[0]!.code, 'ZRH', 'Zurich, not Friedrichshafen across the border')
  // Charleroi and Brussels; Dida files both under the Brussels city code, so both are searched.
  assert.deepEqual(nearbyMajorAirports(knownCity('Louvain-la-Neuve')!).map(airport => airport.code).sort(), ['BRU', 'CRL'])
  assert.equal(nearbyMajorAirports(knownCity('Bergen')!)[0]!.code, 'BGO')
  assert.ok(knownCity('Zürich') && knownCity('zurich'))
  assert.equal(knownCity('Atlantis'), null)
})

test('prices default to the local currency', () => {
  assert.deepEqual(['CH', 'GB', 'ES', 'NO', undefined].map(localCurrency), ['CHF', 'GBP', 'EUR', 'EUR', 'EUR'])
})

test('hotel addresses keep the street and drop Chinese place names', () => {
  assert.equal(hotelAddress('Pilatusstrasse 29, 6002 卢塞恩, 卢塞恩州, 瑞士', 'Lucerne', 'Switzerland'), 'Pilatusstrasse 29, Lucerne, Switzerland')
  assert.equal(hotelAddress('', 'Lucerne', 'Switzerland'), 'Lucerne, Switzerland')
})

test('hotel searches accept a currency', () => {
  const query = parseDidaSearch({ kind: 'hotel', city: 'Lucerne', country: 'Switzerland', countryCode: 'CH', checkIn: '2030-01-01', checkOut: '2030-01-03', adults: 1, currency: 'EUR' })
  assert.equal(query.kind === 'hotel' && query.currency, 'EUR')
  assert.throws(() => parseDidaSearch({ kind: 'hotel', city: 'Lucerne', country: 'Switzerland', countryCode: 'CH', checkIn: '2030-01-01', checkOut: '2030-01-03', adults: 1, currency: 'euro' }))
})

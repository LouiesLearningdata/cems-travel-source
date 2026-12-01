import test from 'node:test'
import assert from 'node:assert/strict'
import { freeTogether, freeIntervals, slotPlanItem } from '../../server/shared/freeTogether.ts'
import { newTrip, validateItinerary } from '../../server/shared/travel.ts'

const item = (date, start, durationMinutes, name) => ({ id: date + start, placeId: null, name, date, start, durationMinutes, latitude: null, longitude: null, locked: false, note: '', reason: '',
  source: { name: 'x', url: '', checkedAt: '', kind: 'traveler' }, transport: { mode: 'public', minutes: null, basis: '', checkedAt: '' } })
const iceland = () => Object.assign(newTrip('custom', '2026-11-05', '2026-11-10'), {
  timeZone: 'Atlantic/Reykjavik', customDestination: { city: 'Reykjavík', country: 'IS', timeZone: 'Atlantic/Reykjavik', latitude: 64.1466, longitude: -21.9426 },
  itinerary: [item('2026-11-08', '08:00', 720, 'Golden Circle tour · back in Reykjavík'), item('2026-11-08', '20:00', 60, 'Guesthouse · cook dinner')],
})
const win = (uid, name, startAt, endAt) => ({ id: uid + startAt, uid, displayName: name, avatarUrl: '', cityName: 'Reykjavik', countryCode: 'IS', startAt, endAt, timeZone: 'Atlantic/Reykjavik', active: true, version: 1 })

test('free intervals skip busy stops and clip to 08:00–23:00', () => {
  assert.deepEqual(freeIntervals([item('d', '08:00', 720, 'tour')]), [[1200, 1380]])
  assert.equal(freeTogether(iceland(), [win('k', 'K', '2026-11-05T21:00:00Z', '2026-11-06T00:00:00Z')], new Date('2026-11-05T12:00:00Z'), 'me')[0].activity, 'night')
  assert.deepEqual(freeIntervals([], 9 * 60 + 30), [[570, 1380]])
})

test('finds the evening after the tour and the next free day, and skips own windows', () => {
  const windows = [win('k', 'K同学', '2026-11-08T17:00:00Z', '2026-11-09T22:00:00Z'), win('me', 'Zeming', '2026-11-08T00:00:00Z', '2026-11-10T00:00:00Z')]
  const slots = freeTogether(iceland(), windows, new Date('2026-11-07T21:00:00Z'), 'me')
  assert.deepEqual(slots.map(s => [s.date, s.start, s.end, s.activity, s.names.join()]), [
    ['2026-11-08', '21:00', '23:00', 'dinner', 'K同学'],
    ['2026-11-09', '08:00', '22:00', 'day', 'K同学'],
  ])
  const plan = slotPlanItem(slots[0], 'Group dinner with K同学', '2026-11-07T21:00:00Z')
  const trip = iceland(); trip.itinerary.push(plan)
  assert.doesNotThrow(() => validateItinerary(trip, trip.itinerary, []))
  assert.equal(freeTogether(trip, windows, new Date('2026-11-07T21:00:00Z'), 'me')[0].start, '21:00')
})

test('ignores other cities, short overlaps and closed windows', () => {
  const trip = iceland(), now = new Date('2026-11-07T21:00:00Z')
  assert.equal(freeTogether(trip, [{ ...win('k', 'K', '2026-11-08T20:00:00Z', '2026-11-08T21:00:00Z') }], now, 'me').length, 0)
  assert.equal(freeTogether(trip, [{ ...win('k', 'K', '2026-11-08T17:00:00Z', '2026-11-09T22:00:00Z'), cityName: 'Akureyri' }], now, 'me').length, 0)
  assert.equal(freeTogether(trip, [{ ...win('k', 'K', '2026-11-08T17:00:00Z', '2026-11-09T22:00:00Z'), active: false }], now, 'me').length, 0)
})

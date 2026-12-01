import test from 'node:test'
import assert from 'node:assert/strict'
import { hourlyInsights, dayVerdict, clearlyBetter } from '../../server/shared/hourlyWeather.ts'
import { validGroupGear } from '../../server/shared/travel.ts'

// Open-Meteo archived forecast for Zermatt, 10 Oct 2026, local CEST hours (as returned on 20 Nov 2026).
const mids = { '12:00': 70, '13:00': 69, '14:00': 53, '15:00': 47, '16:00': 32, '17:00': 45, '18:00': 6 }
const hour = (time, prob, cloud, vis) => ({ time, temperature: 10, precipitation: 0, precipitationProbability: prob, cloudCover: cloud, cloudLow: cloud, cloudMid: mids[time] ?? 0, cloudHigh: 0, visibilityKm: vis, windSpeed: 7, sunshineMinutes: 30 })
const zermatt = {
  latitude: 46.02, longitude: 7.75, date: '2026-10-10', timeZone: 'Europe/Zurich', source: 'archived_forecast', sourceUrl: '', fetchedAt: '', note: '',
  day: { precipitation: 0.2, sunshineHours: 7.9, sunset: '18:52' },
  hours: [hour('12:00', 45, 80, 40.1), hour('13:00', 38, 76, 40.9), hour('14:00', 23, 73, 41.5), hour('15:00', 15, 61, 41.3), hour('16:00', 5, 68, 41.5),
    hour('17:00', 0, 52, 42), hour('18:00', 0, 54, 41.3), hour('19:00', 0, 28, 40.6), hour('20:00', 0, 4, 40.4), hour('21:00', 0, 28, 39.7), hour('22:00', 0, 2, 39)],
}

test('hourly reading finds when rain stops and the clearest dry window before late evening', () => {
  const insight = hourlyInsights(zermatt, '13:00')
  assert.deepEqual(insight.visibility, { min: 39, max: 42 })
  assert.equal(insight.rainStopsAt, '17:00')
  // 22:00 is clearer but more than two hours after sunset, so it is not offered as a photo window.
  assert.deepEqual(insight.bestWindow, { start: '19:00', end: '20:00', cloudFrom: 28, cloudTo: 4, upperClear: true })
  // Mid-level cloud thins 47% → 32% at 16:00: the summit-view moment.
  assert.deepEqual(insight.midThins, { at: '16:00', from: 47, to: 32 })
})

test('no rain-stop line when the rest of the day is already dry', () => {
  assert.equal(hourlyInsights(zermatt, '17:00').rainStopsAt, null)
})

test('a day is only called wet or dry with both rain and sunshine known', () => {
  assert.equal(dayVerdict({ precipitation: 3.1, sunshineHours: 2.4, sunset: null }), 'wet')
  assert.equal(dayVerdict({ precipitation: 0.2, sunshineHours: 7.9, sunset: null }), 'dry')
  assert.equal(dayVerdict({ precipitation: 0.5, sunshineHours: 4, sunset: null }), 'mixed')
  assert.equal(dayVerdict({ precipitation: null, sunshineHours: 7, sunset: null }), 'unknown')
  assert.equal(clearlyBetter({ precipitation: 3.1, sunshineHours: 2.4, sunset: null }, zermatt.day), true)
  assert.equal(clearlyBetter({ precipitation: 3.1, sunshineHours: 2.4, sunset: null }, { precipitation: 0, sunshineHours: 5, sunset: null }), false)
})

test('group gear accepts owners and rejects malformed or extra fields', () => {
  assert.equal(validGroupGear([{ id: 'drone', item: 'Drone', owner: 'Haowen', packed: true }, { id: 'poles', item: 'Hiking poles', owner: 'Zeming', ownerUid: 'u1', packed: false }]), true)
  assert.equal(validGroupGear([{ id: 'x', item: '', owner: 'A', packed: false }]), false)
  assert.equal(validGroupGear([{ id: 'x', item: 'A', owner: 'B', packed: 'yes' }]), false)
  assert.equal(validGroupGear([{ id: 'x', item: 'A', owner: 'B', packed: false, price: 3 }]), false)
  assert.equal(validGroupGear(Array.from({ length: 41 }, (_, i) => ({ id: 'g' + i, item: 'A', owner: 'B', packed: false }))), false)
})

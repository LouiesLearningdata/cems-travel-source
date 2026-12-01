import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { directionsUrl, navigationPath, readNavigationTarget } from '../src/utils/navigation.ts'
import { locateOnce, GeoLocationError } from '../src/utils/geoLocation.ts'

const target = { name: 'Grindelwald First', latitude: 46.6667, longitude: 8.0536 }

test('directions include the actual origin, destination and each supported mode', () => {
  for (const mode of ['transit', 'walking', 'driving']) {
    const url = new URL(directionsUrl(target, { lat: 47.3782, lon: 8.5402 }, mode))
    assert.equal(url.origin + url.pathname, 'https://www.google.com/maps/dir/')
    assert.equal(url.searchParams.get('api'), '1')
    assert.equal(url.searchParams.get('origin'), '47.3782,8.5402')
    assert.equal(url.searchParams.get('destination'), '46.6667,8.0536')
    assert.equal(url.searchParams.get('travelmode'), mode)
  }
})

test('manual addresses and place names survive URL encoding without changing parameters', () => {
  const address = '  Zürich HB & Bahnhofplatz #1, Switzerland  '
  const name = 'Café & Musée, Genève'
  const url = new URL(directionsUrl({ name }, address, 'transit'))
  assert.equal(url.searchParams.get('origin'), address.trim())
  assert.equal(url.searchParams.get('destination'), name)
  assert.equal(url.searchParams.size, 5)
  assert.equal(url.hash, '')
})

test('zero coordinates are valid and missing or invalid starting locations cannot launch directions', () => {
  assert.equal(new URL(directionsUrl(target, { lat: 0, lon: 0 }, 'walking')).searchParams.get('origin'), '0,0')
  for (const from of ['', '   ', { lat: NaN, lon: 8 }, { lat: 91, lon: 8 }, { lat: 47, lon: 181 }]) {
    assert.throws(() => directionsUrl(target, from, 'walking'))
  }
  assert.throws(() => directionsUrl(target, 'Zürich', 'flying'))
})

test('destination navigation round-trips without putting a current location in app history', () => {
  const path = new URL(navigationPath({ ...target, name: '峡谷 & Meiringen' }), 'https://cems.example')
  assert.equal(path.pathname, '/navigate')
  assert.deepEqual([...path.searchParams.keys()], ['name', 'lat', 'lon'])
  assert.deepEqual(readNavigationTarget(Object.fromEntries(path.searchParams)), { ...target, name: '峡谷 & Meiringen' })
  assert.deepEqual(readNavigationTarget({ name: '  Zürich HB  ' }), { name: 'Zürich HB', latitude: null, longitude: null })
})

test('malformed destination coordinates cannot become zero or a misleading partial location', () => {
  for (const query of [{}, { name: 'x', lat: '', lon: '' }, { name: 'x', lat: '46' }, { lat: '91', lon: '8' }, { lat: '46', lon: ['8'] }, { lat: 'NaN', lon: '8' }]) {
    assert.throws(() => readNavigationTarget(query))
  }
})

const originals = new Map(['navigator', 'window', 'localStorage'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]))
function install(key, value) { Object.defineProperty(globalThis, key, { configurable: true, value }) }
function geolocation(run) { install('window', { isSecureContext: true }); install('navigator', { geolocation: { getCurrentPosition: run } }) }
afterEach(() => { for (const [key, descriptor] of originals) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key] } })

test('ephemeral current-location requests bypass old caches and never persist the precise fix', async () => {
  install('localStorage', { getItem() { assert.fail('must not read a cached location') }, setItem() { assert.fail('must not persist this location') } })
  let options
  geolocation((success, _failure, value) => { options = value; success({ coords: { latitude: 47.37, longitude: 8.54, accuracy: 20 }, timestamp: 12345 }) })
  const fix = await locateOnce({ useFresh: true, persist: false })
  assert.deepEqual({ lat: fix.lat, lon: fix.lon, accuracy: fix.accuracy, timestamp: fix.timestamp }, { lat: 47.37, lon: 8.54, accuracy: 20, timestamp: 12345 })
  assert.equal(options.enableHighAccuracy, true)
  assert.equal(options.maximumAge, 0)
  assert.equal(options.timeout, 10000)
})

test('denied, unavailable and timed-out location requests fail with actionable typed errors', async () => {
  for (const [code, expected] of [[1, 'denied'], [2, 'unavailable'], [3, 'timeout']]) {
    geolocation((_success, failure) => failure({ code, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 }))
    await assert.rejects(locateOnce({ persist: false }), error => error instanceof GeoLocationError && error.code === expected)
  }
})

test('unsupported and insecure browsers fail before requesting location', async () => {
  install('navigator', {})
  await assert.rejects(locateOnce({ persist: false }), error => error.code === 'unsupported')
  geolocation(() => assert.fail('must not request location over insecure HTTP'))
  install('window', { isSecureContext: false })
  await assert.rejects(locateOnce({ persist: false }), /HTTPS/)
})

test('invalid device coordinates fail, and late success after failure does not write a cache', async () => {
  geolocation(success => success({ coords: { latitude: 100, longitude: 8, accuracy: 20 }, timestamp: Date.now() }))
  await assert.rejects(locateOnce({ persist: false }), error => error.code === 'unavailable')
  install('localStorage', { setItem() { assert.fail('late callback must not write a cache') } })
  geolocation((success, failure) => {
    failure({ code: 3, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2 })
    success({ coords: { latitude: 47, longitude: 8, accuracy: 20 }, timestamp: Date.now() })
  })
  await assert.rejects(locateOnce({ useFresh: true }), error => error.code === 'timeout')
})

test('browser error codes are classified without instance constants and retain the native reason', async () => {
  for (const [code, expected] of [[1, 'denied'], [2, 'unavailable'], [3, 'timeout']]) {
    geolocation((_success, failure) => failure({ code, message: 'Native location provider failed' }))
    await assert.rejects(locateOnce({ persist: false }), error => error.code === expected && error.detail === 'Native location provider failed')
  }
})

test('live navigation lets Google Maps use the device location, including older stops without coordinates', () => {
  const fromDevice = new URL(directionsUrl({ name: 'National Library, Vienna', placeId: 'verified-place' }, null))
  assert.equal(fromDevice.searchParams.has('origin'), false)
  assert.equal(fromDevice.searchParams.get('destination'), 'National Library, Vienna')
  assert.equal(fromDevice.searchParams.get('destination_place_id'), 'verified-place')
  assert.equal(fromDevice.searchParams.get('dir_action'), 'navigate')
})

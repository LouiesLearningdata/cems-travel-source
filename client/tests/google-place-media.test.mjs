import test from 'node:test'
import assert from 'node:assert/strict'
import { getGooglePlaceMedia, googleMapsSource, matchPhotoPlace, placePhotoQuery } from '../src/utils/googlePlaceMedia.ts'

const library = {
  placeId: 'library-id', name: 'Abbey Library of Saint Gall', lat: 47.42277, lon: 9.37698,
  kind: 'top_sights', photoName: 'places/library-id/photos/photo-resource',
  googleMapsUri: 'https://maps.google.com/?cid=123',
  photoMapsUri: 'https://www.google.com/maps/place/?photoid=123',
  photoAttributions: [{ displayName: 'Photo author', uri: '//maps.google.com/maps/contrib/123' }],
}
const input = { name: '圣加仑修道院图书馆及老城', destination: '圣加仑', lat: 47.423, lon: 9.376 }
const center = { lat: 47.424, lon: 9.377 }

test('translated Google place names can match nearby coordinates but distant namesakes cannot', () => {
  assert.equal(matchPhotoPlace(input, [library], center), library)
  assert.equal(matchPhotoPlace(input, [{ ...library, lat: -33.98, lon: 18.55 }], center), null)
  assert.equal(matchPhotoPlace({ name: 'Mannenberg', destination: '圣加仑' }, [{ ...library, name: 'Mannenberg', lat: -33.98, lon: 18.55 }], center), null)
  assert.equal(matchPhotoPlace(input, [library, { ...library, placeId: 'other', name: 'Another library' }], center), null)
})

test('missing photographs, invalid coordinates and untrusted source URLs remain empty', () => {
  for (const change of [{ photoName: '' }, { lat: null, lon: null }, { googleMapsUri: '', photoMapsUri: 'https://evil.example/maps' }, { photoName: 'places/x/photos/../../anything' }]) {
    assert.equal(matchPhotoPlace(input, [{ ...library, ...change }], center), null)
  }
  for (const url of ['javascript:alert(1)', 'https://google.com.evil.example/maps', 'http://maps.google.com/maps', 'https://www.google.com/search?q=photo']) assert.equal(googleMapsSource(url), '')
  assert.equal(googleMapsSource('//maps.google.com/maps/contrib/123'), 'https://maps.google.com/maps/contrib/123')
})

test('Google photo lookup uses the destination, coordinates, proxy and author attribution without a wiki fallback', async () => {
  const originalFetch = globalThis.fetch, calls = []
  globalThis.fetch = async (url, options) => {
    const query = new URL(String(url), 'https://cems-travel.netlify.app')
    assert.equal(query.pathname, '/api/places')
    assert.equal(options.cache, 'no-store')
    calls.push(query.searchParams)
    return Response.json({ source: 'google', items: query.searchParams.get('limit') === '1' ? [{ ...library, primaryType: 'locality' }] : [library] })
  }
  try {
    const media = await getGooglePlaceMedia(input)
    assert.equal(calls.length, 2)
    assert.ok(calls[1].get('text').includes('圣加仑'))
    assert.equal(calls[1].get('lat'), '47.423')
    assert.equal(media.source, 'google')
    assert.equal(media.title, library.name)
    assert.ok(media.url.startsWith('/api/places?action=photo&name='))
    assert.ok(!media.url.includes('key='))
    assert.deepEqual(media.authors, [{ name: 'Photo author', url: 'https://maps.google.com/maps/contrib/123' }])
    assert.equal(media.page, library.photoMapsUri)
  } finally { globalThis.fetch = originalFetch }
})

test('generic dishes do not become unrelated restaurant photos and unavailable Google data is not substituted', async () => {
  const originalFetch = globalThis.fetch
  let calls = 0
  globalThis.fetch = async () => { calls++; return Response.json({ source: 'none', items: [], reason: 'upstream_failed' }) }
  try {
    assert.equal(await getGooglePlaceMedia({ name: 'Biberli', destination: '圣加仑', food: true }), null)
    assert.equal(calls, 0)
    assert.equal(await getGooglePlaceMedia(input), null)
    assert.equal(calls, 2)
    assert.equal(placePhotoQuery('圣加仑老城漫步', '圣加仑'), '圣加仑老城 圣加仑')
    assert.equal(placePhotoQuery('Lake Lucerne cruise', 'Switzerland'), 'Lake Lucerne Switzerland')
  } finally { globalThis.fetch = originalFetch }
})

test('Netlify search preserves photo credits and photo delivery does not cache or expose a key', async () => {
  const originalFetch = globalThis.fetch, previousKey = process.env.GOOGLE_MAPS_KEY
  process.env.GOOGLE_MAPS_KEY = 'synthetic-test-key'
  const { handler } = await import('../netlify/functions/places.mjs')
  globalThis.fetch = async url => {
    if (String(url).includes('places:searchText')) return Response.json({ places: [{
      id: library.placeId, displayName: { text: library.name }, location: { latitude: library.lat, longitude: library.lon },
      googleMapsUri: library.googleMapsUri, photos: [{ name: library.photoName, googleMapsUri: library.photoMapsUri, authorAttributions: library.photoAttributions }],
    }] })
    return new Response(new Uint8Array([1, 2, 3]), { headers: { 'Content-Type': 'image/jpeg' } })
  }
  try {
    const search = await handler({ httpMethod: 'GET', rawQuery: 'action=search&text=library' })
    const place = JSON.parse(search.body).items[0]
    assert.deepEqual(place.photoAttributions, library.photoAttributions)
    assert.equal(place.photoMapsUri, library.photoMapsUri)
    assert.equal(search.headers['Cache-Control'], 'no-store')
    const photo = await handler({ httpMethod: 'GET', rawQuery: 'action=photo&name=' + encodeURIComponent(library.photoName) })
    assert.equal(photo.statusCode, 200)
    assert.equal(photo.headers['Cache-Control'], 'no-store')
    assert.equal(photo.isBase64Encoded, true)
    assert.ok(!JSON.stringify(photo).includes('synthetic-test-key'))
    const invalid = await handler({ httpMethod: 'GET', rawQuery: 'action=photo&name=places/../../bad' })
    assert.equal(invalid.statusCode, 404)
  } finally {
    globalThis.fetch = originalFetch
    if (previousKey === undefined) delete process.env.GOOGLE_MAPS_KEY
    else process.env.GOOGLE_MAPS_KEY = previousKey
  }
})

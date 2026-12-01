import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../../server/node_modules/esbuild/lib/main.js'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

const root = fileURLToPath(new URL('..', import.meta.url))
const { outputFiles } = await build({
  entryPoints: [resolve(root, 'src/travel/googleRatingPlace.ts')],
  bundle: true, write: false, platform: 'node', format: 'esm',
  alias: { '@': resolve(root, 'src') }, define: { 'import.meta.env': '{}' },
})
const { googleRatingPlaceId, matchGoogleRatingPlace } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'))

const place = { id:'editorial-park', name:'维也纳城市公园', localName:'Stadtpark', latitude:48.2047, longitude:16.3806 }
const result = { placeId:'vienna-park', name:'Stadtpark, Vienna', lat:48.2046, lon:16.3798, address:'Vienna, Austria' }

test('matches the same named place and rejects unrelated or ambiguous Google ratings', () => {
  assert.equal(matchGoogleRatingPlace(place, 'Vienna', [result]), result.placeId)
  assert.equal(matchGoogleRatingPlace(place, 'Vienna', [{ ...result, lat:50 }]), null)
  assert.equal(matchGoogleRatingPlace(place, 'Vienna', [result, { ...result, placeId:'another-park' }]), null)
  assert.equal(matchGoogleRatingPlace(place, 'Vienna', [{ ...result, name:'Another neighbourhood' }]), null)
  assert.equal(matchGoogleRatingPlace({ ...place, latitude:null, longitude:null }, 'Vienna', [{ ...result, address:'Hamburg, Germany' }]), null)
})

test('uses verified catalog and discovered Google IDs directly', async () => {
  const signal = new AbortController().signal
  assert.equal(await googleRatingPlaceId({ ...place, googlePlaceId:result.placeId }, 'Vienna', signal), result.placeId)
  assert.equal(await googleRatingPlaceId({ ...place, id:'google:' + result.placeId }, 'Vienna', signal), result.placeId)
})

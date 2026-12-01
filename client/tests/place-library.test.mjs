import test from 'node:test'
import assert from 'node:assert/strict'
import { searchPlaceLibrary, searchDestinationGuides, toLibraryView, libraryCoverage } from '../src/utils/placeLibrary.ts'

test('places are found by Chinese name, local name, tags and description', () => {
  const byChinese = searchPlaceLibrary('圣家堂')
  assert.equal(byChinese[0].localName, 'Sagrada Família')
  assert.equal(byChinese[0].destination, 'barcelona')
  const byLocal = searchPlaceLibrary('Gornergrat')
  assert.equal(byLocal[0].name, '戈尔内格拉特')
  const byTag = searchPlaceLibrary('冰川')
  assert.ok(byTag.length > 0)
  for (const place of byTag) assert.ok(place.tags.includes('冰川') || place.description.includes('冰川'))
  const byDescription = searchPlaceLibrary('山地铁路')
  assert.ok(byDescription.some(p => p.id === 'ch-gornergrat'))
})

test('a region filter keeps only places of that destination', () => {
  const swiss = searchPlaceLibrary('湖', '瑞士')
  assert.ok(swiss.length > 0)
  for (const place of swiss) assert.equal(place.destination, 'swiss')
  assert.deepEqual(searchPlaceLibrary('圣家堂', '瑞士'), [])
})

test('an uncovered destination returns nothing so the assistant can fall back to live search', () => {
  assert.deepEqual(searchPlaceLibrary('科托尔 巴士'), [])
  assert.deepEqual(searchPlaceLibrary('黑山'), [])
  assert.deepEqual(searchPlaceLibrary('   '), [])
})

test('results carry provenance: official source, check date, coordinate status and honest gaps', () => {
  const [place] = searchPlaceLibrary('马特洪峰冰川天堂')
  assert.equal(place.source.kind, 'official')
  assert.match(place.source.checkedAt, /^\d{4}-\d{2}-\d{2}$/)
  assert.ok(place.source.url.startsWith('https://'))
  assert.equal(place.coordinateStatus, 'verified')
  assert.ok(place.missing.length > 0)
  const [withPhoto] = searchPlaceLibrary('戈尔内格拉特').map(toLibraryView)
  assert.ok(withPhoto.photo)
  assert.ok(!('url' in withPhoto.photo))
  assert.equal(withPhoto.photo.license, 'Public domain')
  assert.equal(withPhoto.destination, '瑞士')
  const [noPhoto] = searchPlaceLibrary('苏内加').map(toLibraryView)
  assert.equal(noPhoto.photo, null)
})

test('starter routes are retrieved per destination as editorial references', () => {
  const guides = searchDestinationGuides('瑞士 自然')
  assert.equal(guides[0].name, '瑞士')
  assert.equal(guides[0].kind, '国家专题')
  assert.ok(guides[0].days.length > 0)
  assert.ok(guides[0].days[0].places.length > 0)
  assert.deepEqual(searchDestinationGuides('黑山'), [])
})

test('coverage reflects the real catalog counts', () => {
  assert.match(libraryCoverage, /瑞士（45）/)
  assert.match(libraryCoverage, /巴塞罗那（12）/)
  assert.match(libraryCoverage, /维也纳（12）/)
})

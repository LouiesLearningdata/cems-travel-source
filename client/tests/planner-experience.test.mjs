import test from 'node:test'
import assert from 'node:assert/strict'
import { italyRoutes, isItaly, planningContext, routeById, routePreview } from '../src/data/planner-routes.ts'
import { mediaTitle, safeImageUrl } from '../src/utils/travelMedia.ts'

test('regional planning retains original goals, constraints and ordered route references', () => {
  const route = italyRoutes[0]
  const text = planningContext('Keep a relaxed pace', ['多洛米蒂', 'Cortina'], route, 'No driving')
  for (const value of ['Keep a relaxed pace', 'Cortina', 'No driving', route.title, route.tradeoff]) assert.ok(text.includes(value))
  assert.ok(text.indexOf(route.days[0].title) < text.indexOf(route.days[1].title))
  assert.equal(planningContext('Only my goals', []), 'Only my goals')
})

test('preview crosses month boundaries without inventing coordinates, weather or verified transport', () => {
  const route = italyRoutes[0], before = JSON.stringify(route)
  const preview = routePreview(route, '2026-12-30')
  assert.deepEqual(preview.days.map(day => day.date), ['2026-12-30','2026-12-31','2027-01-01','2027-01-02','2027-01-03'])
  assert.ok(preview.title.includes('示例预览'))
  assert.equal(preview.model, '编辑示例')
  for (const day of preview.days) {
    assert.equal(day.weather.source, 'unavailable')
    assert.equal(day.transport, undefined)
    assert.ok(day.places.every(place => place.lat === null && place.lon === null))
  }
  assert.equal(JSON.stringify(route), before)
  assert.throws(() => routePreview(route, 'invalid'))
})

test('Italy templates are destination scoped and unknown route IDs cannot become selections', () => {
  assert.ok(isItaly('意大利'))
  assert.ok(isItaly('Italy'))
  assert.equal(isItaly('瑞士'), false)
  assert.equal(routeById('missing'), undefined)
  assert.equal(new Set(italyRoutes.map(route => route.id)).size, italyRoutes.length)
  assert.ok(italyRoutes.every(route => route.source.startsWith('https://') && route.days.length && route.days.every(day=>day.places.length)))
})

test('place and food media use specific subjects, including activities at the same place', () => {
  assert.equal(mediaTitle('布拉耶斯湖划船'), 'Pragser Wildsee')
  assert.equal(mediaTitle('三峰环线徒步'), 'Tre Cime di Lavaredo')
  assert.equal(mediaTitle('意大利烩饭（Risotto）'), 'Risotto')
  assert.equal(mediaTitle('Example（Specific Place）'), 'Specific Place')
})

test('AI-supplied image URLs cannot load arbitrary hosts, scripts or deceptive subdomains', () => {
  for (const value of ['javascript:alert(1)','http://upload.wikimedia.org/file.jpg','https://upload.wikimedia.org.evil.example/file.jpg','https://example.com/file.jpg',null]) assert.equal(safeImageUrl(value), '')
  assert.equal(safeImageUrl('https://upload.wikimedia.org/test.jpg'), 'https://upload.wikimedia.org/test.jpg')
})

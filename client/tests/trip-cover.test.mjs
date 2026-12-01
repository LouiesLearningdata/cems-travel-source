import test from 'node:test'
import assert from 'node:assert/strict'
import { coverCandidates, countryCoverTitle, heroImageUrl, heroSrcSet } from '../src/utils/tripCover.ts'

test('the cover place prefers the specific place written by the traveler over the country', () => {
  const candidates = coverCandidates(
    { id: 3, destination: '意大利' },
    { goals: '意大利 多洛米蒂', style: { planner: { areas: [], customArea: '' } }, selected_pois: ['三峰自然公园（Tre Cime di Lavaredo）', '布拉耶斯湖（Lago di Braies）'] },
    [],
  )
  assert.equal(candidates[0], '多洛米蒂')
  assert.ok(candidates.includes('三峰自然公园（Tre Cime di Lavaredo）'))
  assert.equal(candidates[candidates.length - 1], '意大利')
})

test('a hand-written supplementary area outranks goals, selected spots and the destination', () => {
  const candidates = coverCandidates(
    { id: 3, destination: '意大利' },
    { goals: '意大利 多洛米蒂', style: { planner: { customArea: '科尔蒂纳', areas: ['多洛米蒂'] } }, selected_pois: ['三峰自然公园（Tre Cime di Lavaredo）'] },
    [{ content: '布拉耶斯湖（Lago di Braies）' }],
  )
  assert.deepEqual(candidates, ['科尔蒂纳', '多洛米蒂', '三峰自然公园（Tre Cime di Lavaredo）', '布拉耶斯湖（Lago di Braies）', '意大利'])
})

test('a trip without planning input falls back to the destination itself', () => {
  assert.deepEqual(coverCandidates({ id: 20, destination: '冰岛' }, null, []), ['冰岛'])
  assert.deepEqual(coverCandidates({ id: 21, destination: '冰岛' }, { goals: '冰岛' }, []), ['冰岛'])
})

test('the first formal itinerary stop is used only when no planning input exists', () => {
  const candidates = coverCandidates({ id: 9, destination: '瑞士' }, { goals: '', style: null }, [{ content: '卢塞恩老城' }, { content: '卡佩尔桥' }])
  assert.deepEqual(candidates, ['卢塞恩老城', '瑞士'])
})

test('duplicate candidates are removed and malformed planning input cannot break the cover', () => {
  const candidates = coverCandidates(
    { id: 1, destination: '意大利' },
    { goals: '  ', style: 'not-an-object', selected_pois: ['罗马', 42, ''] },
    [],
  )
  assert.deepEqual(candidates, ['罗马', '意大利'])
})

test('country covers map a scenic place for a country whose article lead image is a flag', () => {
  assert.equal(countryCoverTitle(' 冰岛 '), 'Vatnajökull')
  assert.equal(countryCoverTitle('ICELAND'), 'Vatnajökull')
  assert.equal(countryCoverTitle('意大利'), 'Rome')
  assert.equal(countryCoverTitle('瑞士深度旅行'), 'Matterhorn')
  assert.equal(countryCoverTitle('亚特兰蒂斯'), '')
  assert.equal(countryCoverTitle(''), '')
})

test('a small Wikipedia thumbnail is rewritten to an allowed hero size, other urls stay untouched', () => {
  assert.equal(
    heroImageUrl('https://thumb.wikimedia.org/wikipedia/commons/thumb/8/8f/Vatnaj%C3%B6kull.jpeg/330px-Vatnaj%C3%B6kull.jpeg?utm=1'),
    'https://thumb.wikimedia.org/wikipedia/commons/thumb/8/8f/Vatnaj%C3%B6kull.jpeg/1280px-Vatnaj%C3%B6kull.jpeg?utm=1',
  )
  assert.equal(heroImageUrl('https://upload.wikimedia.org/wikipedia/commons/a/ab/Photo.jpg'), 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Photo.jpg')
  assert.equal(heroImageUrl('not-a-url'), 'not-a-url')
  assert.equal(
    heroSrcSet('https://thumb.wikimedia.org/wikipedia/commons/thumb/8/8f/Vatnaj%C3%B6kull.jpeg/330px-Vatnaj%C3%B6kull.jpeg'),
    'https://thumb.wikimedia.org/wikipedia/commons/thumb/8/8f/Vatnaj%C3%B6kull.jpeg/960px-Vatnaj%C3%B6kull.jpeg 960w, https://thumb.wikimedia.org/wikipedia/commons/thumb/8/8f/Vatnaj%C3%B6kull.jpeg/1280px-Vatnaj%C3%B6kull.jpeg 1280w, https://thumb.wikimedia.org/wikipedia/commons/thumb/8/8f/Vatnaj%C3%B6kull.jpeg/1920px-Vatnaj%C3%B6kull.jpeg 1920w',
  )
  assert.equal(heroSrcSet('https://upload.wikimedia.org/wikipedia/commons/a/ab/Photo.jpg'), '')
})

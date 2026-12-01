import test from 'node:test'
import assert from 'node:assert/strict'
import { effectScope, nextTick, ref } from 'vue'
import { useRegionRecommendation } from '../src/composables/useRegionRecommendation.ts'

const input = () => ({ destination: '圣加仑', startDate: '2026-10-17', endDate: '2026-10-17', goals: '城市漫步', style: null, memberCount: 1 })
const result = destination => ({ destination, best_season: '', climate_tip: '', festivals: [], warnings: [], spots: [{ name: '修道院图书馆' }], foods: [], activities: [] })

function setup(saved = null) {
  const payload = ref(input()), enabled = ref(false), recommendation = ref(saved)
  const requests = [], scope = effectScope()
  let saves = 0
  const state = scope.run(() => useRegionRecommendation({
    input: payload, enabled, recommendation,
    generate: (body, handlers, signal) => new Promise(resolve => requests.push({ body, handlers, signal, resolve })),
    save: () => { saves++ },
  }))
  return { payload, enabled, recommendation, requests, state, scope, saves: () => saves }
}

async function complete(request, destination = '圣加仑') {
  request.handlers.onDone(result(destination))
  request.resolve()
  await nextTick()
}

test('entering the region step after initialization automatically generates once and reuses saved inputs', async () => {
  const f = setup()
  try {
    assert.equal(f.requests.length, 0)
    f.enabled.value = true
    await nextTick()
    assert.equal(f.requests.length, 1)
    assert.equal(f.state.running.value, true)
    await f.state.run()
    assert.equal(f.requests.length, 1, 'double clicks must not create parallel requests')
    await complete(f.requests[0])
    assert.equal(f.saves(), 1)
    assert.equal(f.state.running.value, false)
    assert.equal(f.recommendation.value.input_key, JSON.stringify(f.payload.value))
    f.enabled.value = false
    await nextTick()
    f.enabled.value = true
    await nextTick()
    assert.equal(f.requests.length, 1, 'revisiting a completed step must not regenerate')
  } finally { f.scope.stop() }
})

test('restored recommendations for matching inputs do not generate another model request', async () => {
  const f = setup({ ...result('圣加仑'), input_key: JSON.stringify(input()) })
  try {
    f.enabled.value = true
    await nextTick()
    assert.equal(f.requests.length, 0)
  } finally { f.scope.stop() }
})

test('changing preferences replaces the request and an old response cannot overwrite the new recommendation', async () => {
  const f = setup()
  try {
    f.enabled.value = true
    await nextTick()
    const old = f.requests[0]
    f.payload.value = { ...f.payload.value, destination: '苏黎世' }
    await nextTick()
    assert.equal(old.signal.aborted, true)
    assert.equal(f.requests.length, 2)
    await complete(f.requests[1], '苏黎世')
    await complete(old, '圣加仑')
    assert.equal(f.recommendation.value.destination, '苏黎世')
    assert.equal(f.saves(), 1)
  } finally { f.scope.stop() }
})

test('failures remain visible without retry loops and the retry action starts a fresh request', async () => {
  const f = setup()
  try {
    f.enabled.value = true
    await nextTick()
    f.requests[0].handlers.onError('无法连接推荐服务')
    f.requests[0].resolve()
    await nextTick()
    assert.equal(f.state.error.value, '无法连接推荐服务')
    assert.equal(f.state.running.value, false)
    assert.equal(f.saves(), 0)
    f.enabled.value = false
    await nextTick()
    f.enabled.value = true
    await nextTick()
    assert.equal(f.requests.length, 1)
    const retry = f.state.run()
    assert.equal(f.requests.length, 2)
    await complete(f.requests[1])
    await retry
    assert.equal(f.state.error.value, '')
    assert.equal(f.saves(), 1)
  } finally { f.scope.stop() }
})

test('leaving the planner cancels pending work and prevents saving late results', async () => {
  const f = setup()
  f.enabled.value = true
  await nextTick()
  f.scope.stop()
  assert.equal(f.requests[0].signal.aborted, true)
  await complete(f.requests[0])
  assert.equal(f.saves(), 0)
  assert.equal(f.state.running.value, false)
})

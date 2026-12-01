import test from 'node:test'
import assert from 'node:assert/strict'
import { locale, setLocale, resolveLocale, t, registerMessages, formatNumber } from '../src/i18n.ts'
import { catalogFor } from '../../server/shared/catalog.ts'
import { localizeCatalogPlace } from '../src/i18n/content.ts'
import { PLANNER_STEPS } from '../src/utils/plannerFlow.ts'
import { POI_KIND_META } from '../src/utils/places.ts'
import { BOOKING_TYPES } from '../src/constants.ts'

test('saved language takes precedence, Chinese browser languages select Chinese and all others select English',()=>{
 assert.equal(resolveLocale('zh-CN','en-GB'),'zh-CN');assert.equal(resolveLocale('en-US','zh-TW'),'en-US')
 for(const browser of ['zh','zh-CN','zh-TW'])assert.equal(resolveLocale(null,browser),'zh-CN')
 for(const browser of ['en-US','it-IT',undefined])assert.equal(resolveLocale('invalid',browser),'en-US')
})
test('switching copy preserves arbitrary user text and stable identifiers, and registered messages use the same locale',()=>{
 try {
  assert.equal(locale.value,'zh-CN');registerMessages({'独立模块文案':'Independent module copy'});setLocale('en-US')
  assert.equal(t('我的旅行'),'My trips');assert.equal(t('独立模块文案'),'Independent module copy')
  assert.equal(t('自定义界面文案','Custom interface copy'),'Custom interface copy')
  for(const original of ['这是我自己写的行程笔记','ch-gornergrat','2026-10-23'])assert.equal(t(original),original)
  assert.equal(formatNumber(1234.5,{minimumFractionDigits:2}),'1,234.50')
  setLocale('zh-CN');assert.equal(t('我的旅行'),'我的旅行');assert.equal(t('独立模块文案'),'独立模块文案')
 } finally { setLocale('zh-CN') }
})
test('all 69 authored catalog places have English display copy without changing their source records, IDs or coordinates',()=>{
 const source=['swiss','barcelona','vienna'].flatMap(catalogFor),before=JSON.stringify(source)
 assert.equal(source.length,69)
 try {
  setLocale('en-US')
  for(const original of source){
   const shown=localizeCatalogPlace(original)
   assert.equal(shown.id,original.id);assert.equal(shown.latitude,original.latitude);assert.equal(shown.source.url,original.source.url)
   for(const field of ['name','description','durationBasis','price','opening','transport'])assert.ok(!/[\u3400-\u9fff]/.test(shown[field]),`${original.id}: untranslated ${field}`)
  }
  assert.equal(JSON.stringify(source),before)
 } finally {setLocale('zh-CN')}
})
test('changing the language persists the choice and updates document language even when browser storage fails',()=>{
 const oldWindow=globalThis.window,oldDocument=globalThis.document,writes=[]
 try {
  globalThis.document={documentElement:{lang:''}};globalThis.window={localStorage:{setItem(key,value){writes.push([key,value])}}}
  setLocale('en-US');assert.deepEqual(writes,[['cems-locale','en-US']]);assert.equal(document.documentElement.lang,'en-US')
  globalThis.window.localStorage.setItem=()=>{throw new Error('Storage blocked')}
  setLocale('zh-CN');assert.equal(locale.value,'zh-CN');assert.equal(document.documentElement.lang,'zh-CN')
 } finally {globalThis.window=oldWindow;globalThis.document=oldDocument;setLocale('zh-CN')}
})

test('planning steps, nearby categories and booking labels switch without mutating stored enum values',()=>{
 const metadata=[...PLANNER_STEPS,...POI_KIND_META,...BOOKING_TYPES], before=JSON.stringify(metadata)
 try {
  setLocale('en-US')
  for(const item of metadata)assert.ok(!/[\u3400-\u9fff]/.test(t(item.label)),`Untranslated label: ${item.label}`)
  for(const source of ['AI识别','携程','手动','地点查询','附近搜索','营业信息','前往路线','下一站怎么走？','附近有什么好吃的？','今天的路线怎么安排？'])assert.ok(!/[\u3400-\u9fff]/.test(t(source)),`Untranslated preset: ${source}`)
  assert.equal(JSON.stringify(metadata),before)
 } finally {setLocale('zh-CN')}
})

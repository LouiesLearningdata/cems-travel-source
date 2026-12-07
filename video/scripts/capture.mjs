// Captures the real UI states used in the video, in story order, against the local demo (serve-demo.mts).
import { chromium } from 'file:///Users/johnchen/.npm/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs'
import { readFileSync, mkdirSync } from 'node:fs'
const L = JSON.parse(readFileSync('video/.demo-data/links.json', 'utf8'))
const out = 'video/remotion/public/ui/'; mkdirSync(out, { recursive: true })
const only = process.argv[2]
const browser = await chromium.launch()
const desk = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, locale: 'en-US' })
const page = await desk.newPage()
page.on('pageerror', e => console.log('PAGEERROR', e.message))
const wait = ms => page.waitForTimeout(ms)
const shot = async name => { await page.screenshot({ path: out + name + '.png' }); console.log('shot', name) }
const el = async (sel, name) => { const l = page.locator(sel).first(); await l.scrollIntoViewIfNeeded(); await wait(500); await l.screenshot({ path: out + name + '.png' }); console.log('el', name) }
async function go(url, ms = 9000) {
  await page.goto(url); await page.reload(); const pw = page.locator('#test-password')
  if (await pw.isVisible({ timeout: 6000 }).catch(() => false)) { await pw.fill('password'); await page.getByRole('button', { name: /Continue with test account/ }).click() }
  await wait(ms); await page.evaluate(() => window.scrollTo(0, 0)); await wait(400)
}
const run = step => !only || only.split(',').includes(step)

if (run('plan')) {
  await go(L.planning)
  await shot('d1-overview')
  await go(L.planning.replace('tab=overview', 'tab=plan&day=all'), 12000)
  await shot('d2-itinerary-all')
  await go(L.planning.replace('tab=overview', 'tab=plan&day=2026-10-11'), 12000)
  await shot('d3-day-zermatt')
  await go(L.planning)
  await el('.group-gear', 'd4-gear-before')
  await page.locator('.group-gear label', { hasText: 'Hiking poles' }).click(); await wait(3500)
  await el('.group-gear', 'd5-gear-after')
}
if (run('alert')) {
  await go(L.weatherAlert)
  await page.evaluate(() => document.querySelector('.overview-alerts')?.scrollIntoView({ block: 'center' })); await wait(800)
  await shot('w0-overview-alerts')
  await el('.weather-alert', 'w1-alert-card')
  await page.getByRole('button', { name: 'Review route change' }).click(); await wait(30000)
  await shot('w2-draft')
  const save = page.getByRole('button', { name: /Save this itinerary/ }).first()
  if (await save.isVisible().catch(() => false)) {
    await save.click(); await wait(6000)
    // Reload the saved day so stop photos and intros finish loading, then frame the Zermatt stop.
    await go(L.weatherAlert.replace('tab=overview', 'tab=plan&day=2026-10-10'), 9000)
    for (let i = 0; i < 20 && await page.getByText(/Finding a photo|Searching the web/).count(); i++) await wait(2000)
    await page.getByText('Day 3', { exact: false }).first().evaluate(e => { e.scrollIntoView({ block: 'start' }); window.scrollBy(0, -90) }); await wait(1500)
    await shot('w3-saved')
  } else console.log('NO SAVE BUTTON')
}
if (run('hourly')) {
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, locale: 'en-US', isMobile: true, hasTouch: true })
  const p = await phone.newPage()
  await p.goto(L.zermattHourly); const pw = p.locator('#test-password')
  if (await pw.isVisible({ timeout: 6000 }).catch(() => false)) { await pw.fill('password'); await p.getByRole('button', { name: /Continue with test account/ }).click() }
  await p.waitForTimeout(14000)
  await p.evaluate(() => window.scrollTo(0, 0)); await p.waitForTimeout(400)
  await p.screenshot({ path: out + 'h0-phone-day.png' })
  await p.locator('.day-hourly').first().evaluate(e => { e.scrollIntoView({ block: 'start' }); window.scrollBy(0, -60) }); await p.waitForTimeout(800)
  await p.screenshot({ path: out + 'h1-phone-hourly.png' }); console.log('shot h1')
  await p.locator('.day-hourly').first().screenshot({ path: out + 'h2-hourly-card.png' })
  await phone.close()
}
if (run('classmates')) {
  await go(L.classmates)
  await el('.classmates', 'c1-classmates-card')
  await page.evaluate(() => document.querySelector('.overview-alerts')?.scrollIntoView({ block: 'center' })); await wait(600)
  await shot('c0-overview-classmates')
  await page.getByRole('button', { name: 'Say hi' }).click(); await wait(6000)
  await shot('c2-encounters')
}
await browser.close()

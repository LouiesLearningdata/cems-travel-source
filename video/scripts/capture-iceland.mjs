// Captures the real Iceland UI states for the "Meet along the way" short (needs serve-iceland.mts running).
import { chromium } from 'file:///Users/johnchen/.npm/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs'
import { readFileSync, mkdirSync } from 'node:fs'
const L = JSON.parse(readFileSync('video/.demo-iceland/links.json', 'utf8'))
const out = 'video/remotion/public/ui/'; mkdirSync(out, { recursive: true })
const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 1000, height: 900 }, deviceScaleFactor: 2.5, locale: 'en-US', timezoneId: 'Atlantic/Reykjavik' })
const page = await ctx.newPage()
page.on('pageerror', e => console.log('PAGEERROR', e.message))
const wait = ms => page.waitForTimeout(ms)
const el = async (loc, name) => { await loc.scrollIntoViewIfNeeded(); await wait(500); await loc.screenshot({ path: out + name + '.png' }); console.log('el', name) }
async function go(url, ms = 9000) {
  await page.goto(url); await page.reload(); const pw = page.locator('#test-password')
  if (await pw.isVisible({ timeout: 6000 }).catch(() => false)) { await pw.fill('password'); await page.getByRole('button', { name: /Continue with test account/ }).click() }
  await wait(ms)
  await page.addStyleTag({ content: '.assistant-launcher,[class*=launcher],[class*=fab]{display:none!important}' })
  await page.getByRole('button', { name: 'Travel assistant' }).evaluateAll(els => els.forEach(e => (e.closest('[class]') || e).style.display = 'none'))
}
if (!process.argv.includes('--free')) {
await go(L.nov5)
await el(page.locator('.classmates').first(), 'i1-card-nov5')
}
if (process.argv.includes('--free')) {
await go(L.nov7.replace(/#.*/, '#/encounters?now=2026-11-07T21:10'))
await el(page.locator('section.team-section', { hasText: 'OUR INVITATIONS' }).locator('article').first(), 'i4-accepted')
await go(L.nov7)
await el(page.locator('.classmates').first(), 'i5-free-before')
await page.getByRole('button', { name: 'Add to plan' }).first().click(); await wait(5000)
await el(page.locator('.classmates').first(), 'i6-free-after')
}
await browser.close()

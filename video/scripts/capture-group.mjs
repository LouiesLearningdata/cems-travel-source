// Group calendar (simulated timetables): October view, Haowen's proposal, Zeming accepts.
import { chromium } from 'file:///Users/johnchen/.npm/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs'
import { readFileSync } from 'node:fs'
const L = JSON.parse(readFileSync('video/.demo-data/links.json', 'utf8')), out = 'video/remotion/public/ui/'
const b = await chromium.launch(), page = await (await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, locale: 'en-US' })).newPage()
page.on('pageerror', e => console.log('PAGEERROR', e.message))
await page.goto(L.group); await page.reload()
const pw = page.locator('#test-password'); if (await pw.isVisible({ timeout: 6000 }).catch(() => false)) { await pw.fill('password'); await page.getByRole('button', { name: /Continue with test account/ }).click() }
await page.waitForTimeout(9000)
const cal = page.locator('section, .panel, div').filter({ hasText: 'Group availability' }).last()
await page.getByText('November 2026').scrollIntoViewIfNeeded()
await page.getByText('November 2026').locator('xpath=preceding-sibling::*[1]').click().catch(async () => { await page.locator('text=‹').first().click() })
await page.waitForTimeout(2500)
console.log('month', await page.getByText('October 2026').count())
const avail = page.getByText('Group availability').locator('xpath=ancestor::*[self::section or contains(@class,"panel") or contains(@class,"card")][1]')
await avail.screenshot({ path: out + 'g1-calendar-oct.png' }); console.log('g1')
const prop = page.getByText('Travel proposals').locator('xpath=ancestor::*[self::section or contains(@class,"panel") or contains(@class,"card")][1]')
await prop.scrollIntoViewIfNeeded(); await page.waitForTimeout(500)
await prop.screenshot({ path: out + 'g2-proposal-pending.png' }); console.log('g2')
await page.getByRole('button', { name: 'Accept', exact: true }).first().click(); await page.waitForTimeout(5000)
await prop.screenshot({ path: out + 'g3-proposal-accepted.png' }); console.log('g3')
await avail.scrollIntoViewIfNeeded(); await page.waitForTimeout(800)
await avail.screenshot({ path: out + 'g4-calendar-after.png' }); console.log('g4')
await b.close()

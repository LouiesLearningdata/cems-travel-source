// Re-capture the gear and classmates cards at a narrower window so their text reads larger in the video.
import { chromium } from 'file:///Users/johnchen/.npm/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs'
import { readFileSync } from 'node:fs'
const L = JSON.parse(readFileSync('video/.demo-data/links.json', 'utf8')), out = 'video/remotion/public/ui/'
const b = await chromium.launch(), page = await (await b.newContext({ viewport: { width: 900, height: 900 }, deviceScaleFactor: 2.5, locale: 'en-US' })).newPage()
async function go(url) { await page.goto(url); await page.reload(); const pw = page.locator('#test-password'); if (await pw.isVisible({ timeout: 6000 }).catch(() => false)) { await pw.fill('password'); await page.getByRole('button', { name: /Continue with test account/ }).click() } await page.waitForTimeout(9000) }
const el = async (sel, name) => { const l = page.locator(sel).first(); await l.scrollIntoViewIfNeeded(); await page.waitForTimeout(500); await l.screenshot({ path: out + name + '.png' }); console.log(name) }
await go(L.planning)
const poles = page.locator('.group-gear label', { hasText: 'Hiking poles' })
const ticked = await poles.locator('input').isChecked()
await el('.group-gear', ticked ? 'd5-gear-after' : 'd4-gear-before')
await poles.click(); await page.waitForTimeout(3500)
await el('.group-gear', ticked ? 'd4-gear-before' : 'd5-gear-after')
if (ticked) { await poles.click(); await page.waitForTimeout(3000) } // leave Zeming's poles ticked
await go(L.classmates); await el('.classmates', 'c1-classmates-card')
await b.close()

// Save the swapped draft (as Zeming would after reviewing), then replay 10 Oct 12:30 on a phone and ask for weather.
import { chromium } from 'file:///Users/johnchen/.npm/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs'
import { readFileSync } from 'node:fs'
const links=JSON.parse(readFileSync('video/.demo-data/links.json','utf8'))
const browser=await chromium.launch()
const ctx=await browser.newContext({viewport:{width:1440,height:1000},locale:'en-US'})
const page=await ctx.newPage()
page.on('pageerror',e=>console.log('PAGEERROR',e.message))
async function login(){const pw=page.locator('#test-password');if(await pw.isVisible({timeout:8000}).catch(()=>false)){await pw.fill('password');await page.getByRole('button',{name:/Continue with test account|使用测试账号进入/}).click()}}
await page.goto(links.zermattHourly);await login();await page.waitForTimeout(4000)
await page.setViewportSize({width:390,height:844})
await page.goto(links.zermattHourly);await page.waitForTimeout(6000)
await page.getByRole('button',{name:/Travel assistant/}).first().click();await page.waitForTimeout(1500)
await page.locator('textarea').last().fill('Refresh today\'s weather for Zermatt. When is the best light for photos?');await page.getByRole('button',{name:/^Send/}).last().click()
await page.waitForTimeout(25000)
const card=page.locator('.hourly').first()
if(await card.count()){await card.scrollIntoViewIfNeeded();await page.waitForTimeout(800)}
await page.screenshot({path:'video/preview/shots/hourly-phone.png'})
console.log('hourly cards',await page.locator('.hourly').count())
await browser.close()

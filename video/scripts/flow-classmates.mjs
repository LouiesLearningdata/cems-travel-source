import { chromium } from 'file:///Users/johnchen/.npm/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs'
import { readFileSync } from 'node:fs'
const links=JSON.parse(readFileSync('video/.demo-data/links.json','utf8'))
const browser=await chromium.launch()
const page=await browser.newPage({viewport:{width:1440,height:1000},locale:'en-US'})
page.on('pageerror',e=>console.log('PAGEERROR',e.message))
await page.goto(links.classmates)
const pw=page.locator('#test-password');if(await pw.isVisible({timeout:8000}).catch(()=>false)){await pw.fill('password');await page.getByRole('button',{name:/Continue with test account|使用测试账号进入/}).click()}
await page.waitForTimeout(10000)
const gear=page.locator('.group-gear').first();await gear.evaluate(e=>e.scrollIntoView({block:'center'}));await page.waitForTimeout(800)
await gear.screenshot({path:'video/preview/shots/gear.png'})
await page.locator('.classmates').first().screenshot({path:'video/preview/shots/classmates.png'})
await page.getByRole('button',{name:'Say hi'}).click();await page.waitForTimeout(5000)
console.log(page.url());await page.screenshot({path:'video/preview/shots/encounters-prefill.png'})
await browser.close()

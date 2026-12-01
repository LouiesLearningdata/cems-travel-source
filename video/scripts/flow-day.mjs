// Phone view of today's itinerary at a replayed time; scrolls to a selector and screenshots.
import { chromium } from 'playwright'
const [,,url,selector,out,w='390',h='844']=process.argv
const browser=await chromium.launch()
const page=await browser.newPage({viewport:{width:+w,height:+h},locale:'en-US',deviceScaleFactor:2})
page.on('pageerror',e=>console.log('PAGEERROR',e.message))
await page.goto(url)
const pw=page.locator('#test-password');if(await pw.isVisible({timeout:8000}).catch(()=>false)){await pw.fill('password');await page.getByRole('button',{name:/Continue with test account|使用测试账号进入/}).click()}
await page.waitForTimeout(12000)
const el=page.locator(selector).first()
console.log('found',await el.count())
if(await el.count()){await el.evaluate(e=>e.scrollIntoView({block:'start'}));await page.evaluate(()=>window.scrollBy(0,-70));await page.waitForTimeout(1000)}
await page.screenshot({path:out})
await browser.close()

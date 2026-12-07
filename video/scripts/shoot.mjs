// Usage: node video/scripts/shoot.mjs <url> <out.png> [width] [height] [clickText]
import { chromium } from 'file:///Users/johnchen/.npm/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs'
const [,,url,out,w='1440',h='1000',click]=process.argv
const browser=await chromium.launch()
const page=await browser.newPage({viewport:{width:+w,height:+h},locale:'en-US'})
page.on('pageerror',e=>console.log('PAGEERROR',e.message))
await page.goto(url,{waitUntil:'domcontentloaded'})
const pw=page.locator('#test-password')
if(await pw.isVisible({timeout:8000}).catch(()=>false)){await pw.fill('password');await page.getByRole('button',{name:/使用测试账号进入|Continue with test account/}).click()}
await page.waitForTimeout(9000)
if(click){await page.getByRole('button',{name:click}).first().click();await page.waitForTimeout(12000)}
await page.screenshot({path:out,fullPage:false})
console.log(await page.evaluate(()=>location.href))
await browser.close()

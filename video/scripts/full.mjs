// Full-page screenshot of a replayed URL, logging page errors. Usage: node video/scripts/full.mjs <url> <out.png> [width]
import { chromium } from 'file:///Users/johnchen/.npm/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs'
const [,,url,out,w='1440']=process.argv
const b=await chromium.launch();const p=await b.newPage({viewport:{width:+w,height:1000},locale:'en-US'})
p.on('pageerror',e=>console.log('PAGEERROR',e.message));p.on('console',m=>{if(m.type()==='error')console.log('CONSOLE',m.text().slice(0,200))})
await p.goto(url);const pw=p.locator('#test-password');if(await pw.isVisible({timeout:8000}).catch(()=>false)){await pw.fill('password');await p.getByRole('button',{name:/Continue with test account/}).click()}
await p.waitForTimeout(10000);console.log(p.url(),'gear',await p.locator('.group-gear').count(),'summary',await p.locator('.overview-summary').count())
await p.screenshot({path:out,fullPage:true});await b.close()

import { chromium } from './vendor/playwright-core/index.mjs';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--no-sandbox'] });
try {
 const page=await browser.newPage({viewport:{width:1280,height:720}});
 page.on('response', r=>{if(r.status()>=400) console.log('HTTP',r.status(),r.url())});
 page.on('requestfailed', r=>console.log('FAILED',r.url(),r.failure()?.errorText));
 page.on('console', m=>console.log('CONSOLE',m.type(),m.text()));
 page.on('pageerror', e=>console.log('PAGEERROR',e.message));
 await page.goto('http://127.0.0.1:4174/',{waitUntil:'networkidle',timeout:15000});
 await page.waitForTimeout(3000);
 console.log('READY',await page.title(), (await page.locator('body').innerText()).length);
} finally {await browser.close()}

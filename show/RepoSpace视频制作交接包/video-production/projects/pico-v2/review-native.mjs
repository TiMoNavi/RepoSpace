import {chromium} from './vendor/playwright-core/index.mjs'
import fs from 'node:fs'
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--allow-file-access-from-files']})
try{
 const page=await browser.newPage()
 page.on('pageerror',e=>console.error(e.message))
 await page.goto(new URL('index.html',import.meta.url).href)
 await page.evaluate(()=>window.ready)
 const data=await page.evaluate(()=>{
  const board=document.createElement("canvas")
  board.width=1500
  board.height=6*282
  const g=board.getContext("2d")
  g.font="bold 16px Arial"
  ;[16,37,45,52,56,60,66,72,80,93,104,116,141,159,189,198,218,234].forEach((t,i)=>{
   window.__timelines.main.seek(t,false)
   const x=i%3*500,y=Math.floor(i/3)*282
   g.drawImage(film,x,y,500,281)
   g.fillStyle="gold"
   g.fillText(t,x+5,y+275)
  })
  return board.toDataURL("image/jpeg",.94).split(',')[1]
 })
 fs.writeFileSync("TEMP/native-review.jpg",Buffer.from(data,"base64"))
}finally{await browser.close()}

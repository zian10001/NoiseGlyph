// No remote requests. Add --scan for an independent ZBar decode of every
// poster after resizing and JPEG re-encoding. Nothing is saved to the repo.
const {chromium,firefox}=require('playwright')
const {execFileSync}=require('node:child_process')
const assert=require('node:assert/strict')
const {join}=require('node:path')
const {pathToFileURL}=require('node:url')
const site='https://zian10001.github.io/NoiseGlyph/'
const url=pathToFileURL(join(__dirname,'index.html')).href
const paths={
 heart:'M160 163 C139 144 57 106 58 62 C60 12 124 -4 160 44 C196 -4 260 12 262 62 C263 106 181 144 160 163Z',
 cat:'M69 80 Q59 50 66 10 Q94 18 118 40 Q160 29 202 40 Q226 18 254 10 Q261 50 251 80 C284 168 173 171 160 171 C147 171 36 168 69 80 Z M96 97 Q114 94 129 110 Q103 120 96 97Z M191 110 Q206 94 224 97 Q217 120 191 110Z M150 126 Q160 122 170 126 L160 136 Z',
 fish:'M76 82 Q168 -25 302 92 Q193 207 76 104 L12 148 L32 92 L12 36Z M235 79 a10 10 0 1 0 20 0a10 10 0 1 0 -20 0Z',
 star:'M160 5 L184 61 L248 68 L199 109 L214 173 L160 141 L106 173 L121 109 L72 68 L136 61Z',
 ring:'M160 8 a82 82 0 1 1 0 164a82 82 0 1 1 0 -164Z M160 32a58 58 0 1 1 0 116a58 58 0 1 1 0 -116Z',
 bolt:'M176 7H236L160 78H220L80 177L137 105H91Z',
 face:'M160 6a84 84 0 1 1 0 168a84 84 0 1 1 0 -168Z M128 63a10 13 0 1 1 0 26a10 13 0 1 1 0 -26Z M192 63a10 13 0 1 1 0 26a10 13 0 1 1 0 -26Z M111 109Q160 180 209 109L200 104Q160 158 120 104Z',
 squared:'M23 25H297V155H23Z M45 45H275V135H45Z',
 squares:Array.from({length:120},(_,i)=>'M'+(32+i%15*17)+' '+(19+Math.floor(i/15)*18)+'h12v12h-12Z').join(' '),
 trees:Array.from({length:9},(_,i)=>'M'+(20+i*34)+' '+(20+i%3*20)+'l28 55h-12l21 36h-30v26h-14v-26h-30l21 -36h-12Z').join(' '),
 wave:'M10 90 Q35 0 60 90T110 90T160 90T210 90T260 90T310 90 L310 115Q285 205 260 115T210 115T160 115T110 115T60 115T10 115Z',
 flower:Array.from({length:12},(_,i)=>{let t=i*Math.PI/6,x=160+Math.cos(t)*49,y=90+Math.sin(t)*49;return 'M'+x+' '+y+'a21 21 0 1 1 0 42a21 21 0 1 1 0 -42Z'}).join(' '),
}
;(async()=>{
 const fx=process.argv.includes('--firefox')
 const browser=await (fx?firefox:chromium).launch(fx?{}:{executablePath:process.env.CHROMIUM_PATH})
 try{
  const p=await browser.newPage({viewport:{width:390,height:780},isMobile:!fx,hasTouch:true,offline:true,
    userAgent:'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile MicroMessenger/8.0'})
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())})
  p.setDefaultTimeout(20000)
  await p.goto(url);await p.tap('#editorTab');await p.tap('[data-main="image"]')
  const r=await browser.newPage({offline:true,reducedMotion:'reduce'})
  r.on('pageerror',e=>errors.push(e.message))
  r.on('request',req=>{if(/^https?:/.test(req.url()))errors.push(req.url())})
  const map={},posters=[]
  const save=async id=>{
   await p.tap('#shareShape')
   await p.waitForSelector('#shareSheet[open]')
   await p.locator('#invite').evaluate(im=>im.decode())
   const s=await p.inputValue('#demoUrl')
   assert.ok(s.startsWith(site+'#p=')&&s.length<=320)
   const stat=await p.innerText('#shapeStats')
   const score=stat.includes('无损')?100:Number(stat.match(/(\d+)%/)?.[1])
   assert.ok(score>=85,id+' '+stat)
   const png=(await p.getAttribute('#invite','src')).split(',')[1]
   // In classic mode the foreground is stationary. Recover it from 40
   // receiver frames, independently of the link decoder and sender preview.
   const expected=await p.locator('#shapeThumb').evaluate(c=>{
     const data=c.getContext('2d').getImageData(0,0,320,180).data
     return Array.from({length:57600},(_,i)=>+(data[4*i+3]>0)).join('')
   })
   await r.goto(url+new URL(s).hash)
   await r.waitForSelector('#letterTitle')
   await r.locator('#showSeek').evaluate(el=>{el.value=0;el.oninput()})
   const actual=await r.evaluate(()=>{
     const bar=document.getElementById('showSeek')
     const ctx=document.getElementById('theatre').getContext('2d')
     const first=ctx.getImageData(0,0,320,180).data
     const stationary=new Uint8Array(57600).fill(1)
     for(let n=1;n<40;n++){
       bar.value=n;bar.oninput()
       const frame=ctx.getImageData(0,0,320,180).data
       for(let i=0;i<57600;i++)if(frame[i*4]!==first[i*4])stationary[i]=0
     }
     return stationary.join('')
   })
   assert.ok(actual===expected,id+' receiver motion differs from the decoded thumbnail')
   posters.push({id,url:s,png})
   map[id]=s
   console.log(id,stat)
   await p.tap('#shareClose')
  }
  for(const [id,d] of Object.entries(paths)){
   const type={cat:'image/png',ring:'image/jpeg',fish:'image/webp'}[id]||'image/svg+xml'
   const svg='<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" viewBox="0 0 320 180"><path fill-rule="evenodd" d="'+d+'"/></svg>'
   const buffer=type==='image/svg+xml'?Buffer.from(svg):Buffer.from(await p.evaluate(({type,d})=>{
      const c=document.createElement('canvas');c.width=960;c.height=540
      const g=c.getContext('2d');g.scale(3,3)
      if(type==='image/jpeg'){g.fillStyle='white';g.fillRect(0,0,320,180)}
      g.fillStyle='#0a0a0c';g.fill(new Path2D(d),'evenodd');return c.toDataURL(type).split(',')[1]
   },{type,d}),'base64')
   const name=id+'.'+type.split('/')[1].split('+')[0]
   await p.setInputFiles('#artInput',{name,mimeType:type,buffer})
   await p.waitForFunction(name=>document.getElementById('imgName').textContent===name,name)
   await save(id)
  }
  await p.tap('[data-source="paint"]');await p.waitForSelector('#pad[open]')
  const board=await p.locator('#board').boundingBox()
  for(const path of [[[.16,.3],[.32,.74],[.5,.28],[.68,.74],[.84,.3]],[[.32,.85],[.68,.85]]]){
    for(let i=0;i<path.length;i++){
      const x=board.x+board.width*path[i][0],y=board.y+board.height*path[i][1]
      await p.mouse.move(x,y);if(i===0)await p.mouse.down()
    }
    await p.mouse.up()
  }
  await p.click('#padDone');await save('draw')
  assert.equal(new Set(Object.values(map)).size,13)
  // A fixed v1 link from a previous run must remain readable.
  await r.goto(url+'#p=AQAUAAAwOQGuQ0Ot6YECyf7tgB9foef5Otx9RNhAlLU5_IwQ8Eg')
  await r.waitForSelector('#letterTitle')
  assert.ok(!await r.isVisible('#invalidLink'))
  await p.goto(url+'?from=singlemessage'+new URL(map.cat).hash)
  await p.waitForSelector('#letterTitle')
  await p.tap('#openShare')
  assert.ok(!await p.isVisible('#shareProof'))
  assert.equal(await p.inputValue('#demoUrl'),map.cat)
  await p.tap('#shareClose');await p.tap('#writeText')
  await p.waitForSelector('#imagePane')
  assert.deepEqual(errors,[])
  if(process.argv.includes('--scan')){
    const result=execFileSync(process.env.PYTHON||'python3',[join(__dirname,'scan-qr.test.py')],{
      input:JSON.stringify(posters),encoding:'utf8'})
    console.log(result.trim())
  }
  console.log('PASS',fx?'Firefox':'Chromium','13 shapes, offline, link budgets and re-sharing')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})

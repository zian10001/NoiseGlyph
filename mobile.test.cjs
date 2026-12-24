// Playwright touch and WebView capability simulations. Never contact a public
// host or send the file. GitHub Pages responses are served from this checkout.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const {readFileSync,mkdtempSync,rmSync}=require('node:fs')
const {join}=require('node:path')
const {pathToFileURL}=require('node:url')
const {tmpdir}=require('node:os')
const {execFileSync}=require('node:child_process')
const pages='https://zian10001.github.io/NoiseGlyph/'
// Exercise the download attribute over real same-origin HTTP on loopback.
// Network routing stubs cannot deliver browser-managed downloads.
const server=require('node:http').createServer((req,res)=>{
  const pathname=new URL(req.url,'http://localhost/').pathname
  const file=pathname.split('/').pop()||'index.html'
  if(!['index.html','NoiseGlyph-AI.html'].includes(file)){
    res.writeHead(404);res.end();return
  }
  res.writeHead(200,{'Content-Type':'text/html; charset=UTF-8'})
  res.end(readFileSync(join(__dirname,file)))
})
let local
const android='Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36'
const iphone='Mozilla/5.0 (iPhone; CPU iPhone OS 17_3 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148'
const wx=' MicroMessenger/8.0.51'
const tmp=mkdtempSync(join(tmpdir(),'ng-touch-'))
const errors=[]
async function device(browser,width,height,agent,mode='none'){
  const p=await browser.newPage({viewport:{width,height},userAgent:agent,isMobile:true,hasTouch:true,
    deviceScaleFactor:2,acceptDownloads:true,reducedMotion:'no-preference'})
  p.setDefaultTimeout(12500)
  p.on('pageerror',e=>{console.error(e.message);errors.push(e.message)})
  await p.route('**/*',r=>{
    const address=r.request().url()
    if(!/^https?:/.test(address))return r.continue()
    if(address.startsWith(local))return r.continue()
    errors.push(address);return r.abort()
  })
  await p.addInitScript(mode=>{
    // No platform API or real account is used by these tests.
    window.sent=[];window.copied=[]
    const mock=(key,value)=>Object.defineProperty(navigator,key,{value,configurable:true})
    const native=mode==='native'
    mock('canShare',native?data=>data.files?.length===1:undefined)
    mock('share',native?async data=>{
      const f=data.files?.[0]
      window.sent.push(f?[f.type,f.size]:data.url)
    }:undefined)
    mock('clipboard',native?{writeText:async s=>window.copied.push(s)}:undefined)
    if(!native){
      document.execCommand=()=>false
      Element.prototype.requestFullscreen=undefined
    }
    if(mode==='legacy'){
      HTMLDialogElement.prototype.showModal=undefined
      HTMLDialogElement.prototype.close=undefined
      window.VideoEncoder=undefined;window.VideoDecoder=undefined
    }
  },mode)
  return p
}
async function layout(p){
  const info=await p.evaluate(()=>[innerWidth,document.documentElement.scrollWidth])
  assert.ok(info[1]<=info[0]+1,'overflow '+info)
}
async function swipe(p,left){
  const cdp=await p.context().newCDPSession(p)
  const box=await p.locator('#theatre').boundingBox()
  for(let i=0;i<=5;i++){
    const x=box.x+box.width*(left ? 0.8-i*0.12 : 0.2+i*0.12)
    await cdp.send('Input.dispatchTouchEvent',{type:i?'touchMove':'touchStart',touchPoints:[{x,y:box.y+box.height*.5}]})
  }
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
  await cdp.detach()
}
async function sharing(p,native){
  await p.goto(local+'?demo=koi&from=timeline&ignored=DO_NOT_SHARE#secret')
  const tap=id=>p.tap('#'+id)
  const selected=()=>p.getAttribute('#gallery [aria-pressed=true]','data-art')
  assert.equal(await selected(),'1')
  await p.waitForFunction(()=>+document.getElementById('showSeek').value>1)
  await tap('theatre')
  const n=await p.inputValue('#showSeek')
  await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())))))
  assert.equal(await p.inputValue('#showSeek'),n)
  assert.match(await p.textContent('#showTime'),/^#\d{3}$/)
  await swipe(p,true);assert.equal(await selected(),'2')
  await swipe(p,false);assert.equal(await selected(),'1')
  await p.waitForFunction(()=>+document.getElementById('showSeek').value>0)
  if(!native){
    await tap('showFull');await p.waitForSelector('#bigPlayer.max');assert.match(await p.getAttribute('#bigPlayer','class'),/max/)
    await tap('showFull');await p.waitForSelector('#bigPlayer:not(.max)');assert.doesNotMatch(await p.getAttribute('#bigPlayer','class'),/max/)
  }
  for(const [i,key] of ['gallop','koi','type'].entries()){
    await p.tap('[data-art="'+i+'"]')
    await p.waitForSelector('[data-art="'+i+'"][aria-pressed="true"]')
    const url=pages+'?demo='+key
    assert.equal(new URL(p.url()).searchParams.get('demo'),key)
    await tap('openShare')
    await p.waitForSelector('#shareSheet[open]')
    assert.equal(await p.inputValue('#demoUrl'),url)
    assert.equal(await p.isVisible('#sendDemo'),native)
    assert.equal(await p.isVisible('#keepInvite'),native)
    assert.ok(await p.locator('#invite').evaluate(q=>q.naturalWidth===900&&q.naturalHeight===1120))
    await tap('copyDemo')
    if(native){
      assert.equal(await p.evaluate(()=>window.copied.pop()),url)
      await tap('sendDemo')
      assert.equal(await p.evaluate(()=>window.sent.pop()),url)
    }else{
      assert.match(await p.textContent('#shareMsg'),/手动/)
    }
    await tap('shareClose');await p.waitForSelector('#shareSheet',{state:'hidden'})
  }
  await p.reload()
  assert.equal(await selected(),'2')
  await layout(p)
  console.log('PASS public demo links, pause, swipe, sharing and copy fallbacks',native)
}
async function film(p,native){
  const tap=id=>p.tap('#'+id)
  await tap('editorTab')
  await p.fill('#words','TEST')
  await layout(p)
  await tap('export')
  await p.waitForSelector('#filmSheet[open]',{timeout:90000})
  assert.equal(await p.isVisible('#sendFilm'),native)
  assert.ok(await p.locator('#filmPreview').evaluate(v=>v.playsInline&&v.muted&&v.src.startsWith('blob:')))
  assert.equal(await p.isVisible('#handNote'),!native)
  assert.ok(!p.url().includes('TEST'))
  if(native){
    await tap('sendFilm')
    const [type,n]=await p.evaluate(()=>window.sent.pop())
    assert.ok(type==='video/mp4'&&n>1000000)
  }
  const wait=p.waitForEvent('download')
  await tap('saveFilm')
  const file=join(tmp,'check.mp4');await (await wait).saveAs(file)
  const stream=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json',file])).streams[0]
  assert.deepEqual([stream.width,stream.height,stream.nb_frames,stream.r_frame_rate],[1280,720,'240','30/1'])
  await tap('filmClose');await p.waitForSelector('#filmSheet',{state:'hidden'})
  await tap('exploreTab')
  await tap('openShare');assert.equal(await p.inputValue('#demoUrl'),pages+'?demo=type')
  await tap('shareClose')
  console.log('PASS mobile export, explicit save, file sharing availability',native)
}
// Each digest covers 240 × 320 × 180 pixels from the real scrubber. Sample
// the canvas itself so a pause-only overlay or an incorrect seed fails.
async function frameDigest(p,editor){
  return p.evaluate(async editor=>{
    const bar=document.getElementById(editor?'scrub':'showSeek')
    const ctx=document.getElementById(editor?'screen':'theatre').getContext('2d')
    const grid=new Uint8Array(57600*240)
    for(let k=0;k<240;k++){
      bar.value=k;bar.oninput()
      const v=ctx.getImageData(0,0,320,180).data
      for(let j=0;j<57600;j++)grid[k*57600+j]=v[j*4]
    }
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',grid)))
  },editor)
}

async function letters(browser,native){
  const ua=native?iphone+wx:android+wx
  const make=()=>device(browser,390,780,ua,native?'native':'legacy')
  const p=await make(),r=await make()
  const file=pathToFileURL(join(__dirname,native?'NoiseGlyph-AI.html':'index.html')).href
  await p.context().setOffline(true)
  await p.goto(file+'?demo=koi&from=DO_NOT_SHARE#ignored')
  await p.tap('#writeText')
  assert.equal(await p.isVisible('#words'),true)
  for(const t of [' ','三\n行\n字','多'.repeat(41)]){
    await p.fill('#words',t)
    await p.waitForSelector('#shareWords:disabled')
  }
  const text=native?'见字如面':'你好 🌏\nA+B #&?'
  await p.fill('#words',text)
  if(!native){
    await p.tap('[data-style="counter"]')
    await p.selectOption('#grain','8')
    await p.selectOption('#fontFamily','serif')
    await p.selectOption('#weightPick','700')
    await p.selectOption('#scriptPick','zh-Hans')
    await p.tap('#shuffle')
    await p.tap('#moreSettings summary')
    await p.tap('#up')
    await p.locator('#size').press('ArrowLeft')
  }
  await p.tap('#shareWords')
  const url=await p.inputValue('#demoUrl'),hash=new URL(url).hash
  assert.equal(url,pages+hash)
  assert.match(hash,/^#t=[A-Za-z0-9_-]+$/)
  assert.doesNotMatch(url,/DO_NOT_SHARE|ignored|\.html|file:/)
  assert.equal(Buffer.from(hash.slice(3),'base64url').subarray(12).toString(),text)
  await p.locator('#invite').evaluate(i=>i.decode())
  const poster=await p.getAttribute('#invite','src')
  assert.ok(poster.startsWith('data:image/png;base64,'))
  await p.tap('#copyDemo')
  if(native){
    assert.equal(await p.evaluate(()=>window.copied.pop()),url)
    await p.tap('#sendDemo')
    assert.equal(await p.evaluate(()=>window.sent.pop()),url)
  }else assert.match(await p.textContent('#shareMsg'),/手动/)
  await p.tap('#shareClose')
  const digest=await frameDigest(p,true)
  // Simulate opening in a fresh WeChat webview. Fragments never reach HTTP.
  let requests=[]
  r.on('request',req=>requests.push(req.url()))
  await r.goto(local+'?from=timeline'+hash+'&isappinstalled=0')
  await r.waitForSelector('#letterTitle')
  await r.waitForFunction(()=>+document.getElementById('showSeek').value>1)
  assert.equal(await r.isVisible('#reveal'),false)
  assert.equal(await r.isVisible('#collection'),false)
  assert.ok(!(await r.innerText('body')).includes(text.split('\n')[0]))
  assert.equal(await r.inputValue('#words'),'风清气正')
  assert.deepEqual(requests,[local+'?from=timeline'])
  const pixels=()=>r.locator('#theatre').evaluate(x=>x.toDataURL())
  await r.tap('#theatre')
  const paused=await pixels()
  await r.waitForTimeout(175)
  assert.equal(await pixels(),paused)
  await r.tap('#theatre')
  await r.waitForTimeout(160)
  assert.notEqual(await pixels(),paused)
  assert.deepEqual(await frameDigest(r,false),digest)
  await r.tap('#openShare')
  assert.equal(await r.inputValue('#demoUrl'),url)
  assert.equal(await r.getAttribute('#invite','src'),poster)
  await r.tap('#shareClose')
  await r.tap('#allDemos')
  assert.equal(new URL(r.url()).hash,'')
  await r.waitForSelector('#collection')
  await r.goBack()
  await r.waitForSelector('#letterTitle')
  await r.tap('#writeText')
  assert.equal(await r.inputValue('#words'),'风清气正')
  await r.fill('#words','local draft')
  await r.goto(local+'?from=timeline'+hash.slice(0,-2))
  await r.waitForSelector('#invalidLink')
  await r.waitForSelector('#collection')
  await r.goto(local+'?from=timeline'+hash)
  await r.waitForSelector('#letterTitle')
  await r.tap('#editorTab')
  assert.equal(await r.inputValue('#words'),'local draft')
  // A second share with the same base URL must not retain the previous scene.
  await p.fill('#words','<b>你好</b>\n?!')
  await p.tap('#shareWords')
  const next=new URL(await p.inputValue('#demoUrl')).hash
  assert.notEqual(next,hash)
  await r.goto(local+'?from=timeline'+next)
  await r.waitForSelector('#letterTitle')
  await r.tap('#openShare')
  assert.equal(await r.inputValue('#demoUrl'),pages+next)
  await r.tap('#shareClose')
  await r.context().setOffline(true)
  await r.goto(file+hash)
  await r.waitForSelector('#letterTitle')
  assert.equal(await r.isVisible('#invalidLink'),false)
  assert.deepEqual(errors,[])
  await r.close();await p.close()
  console.log('PASS text link, 240 frames, hold, reshare, invalid input, draft isolation, offline',native)
}

async function pictures(browser,native){
  const make=()=>device(browser,390,780,native?iphone+wx:android+wx,native?'native':'legacy')
  const p=await make(),r=await make()
  const file=pathToFileURL(join(__dirname,native?'NoiseGlyph-AI.html':'index.html')).href
  await p.context().setOffline(true)
  await p.goto(file+'?from=LOCAL_ONLY#secret')
  await p.tap('#editorTab');await p.tap('[data-main="image"]')
  assert.ok(await p.isDisabled('#shareShape'))
  const load=async name=>{
    const svg='<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180">'+
      '<title>'+name+'</title><path fill-rule="evenodd" d="M10 8H310V172H10Z M45 35H275V145H45Z"/></svg>'
    await p.setInputFiles('#artInput',{name,mimeType:'image/svg+xml',buffer:Buffer.from(svg)})
    await p.waitForFunction(name=>document.getElementById('imgName').textContent===name,name)
  }
  if(native){
    await load('LOCAL_ONLY.svg')
    await p.tap('[data-style="lateral"]');await p.selectOption('#grain','8')
    await p.tap('#moreSettings summary');await p.tap('#up');await p.tap('#shuffle')
  }else{
    await p.tap('[data-source="paint"]');await p.waitForSelector('#pad[open]')
    const b=await p.locator('#board').boundingBox()
    await p.mouse.move(b.x+b.width*.25,b.y+b.height*.25)
    await p.mouse.down()
    await p.mouse.move(b.x+b.width*.5,b.y+b.height*.75)
    await p.mouse.move(b.x+b.width*.75,b.y+b.height*.25)
    await p.mouse.up()
    await p.tap('#padDone')
  }
  await p.tap('#shareShape');await layout(p)
  assert.match(await p.innerText('#shapeStats'),/轮廓无损/)
  const url=await p.inputValue('#demoUrl'),hash=new URL(url).hash
  assert.equal(url,pages+hash)
  assert.ok(url.length<=320&&/^#p=[A-Za-z0-9_-]+$/.test(hash))
  assert.ok(await p.isVisible('#shapeThumb'))
  await p.tap('#shareClose')
  if(native){
    await load('other-name.svg')
    await p.tap('#shareShape')
    assert.equal(await p.inputValue('#demoUrl'),url,'filename or metadata changed payload')
    await p.tap('#shareClose')
  }
  const frames=await frameDigest(p,true)
  const requests=[]
  r.on('request',req=>requests.push(req.url()))
  await r.goto(local+'?from=timeline'+hash+'&isappinstalled=0')
  await r.waitForSelector('#letterTitle')
  assert.match(await r.textContent('#letterTitle'),/画/)
  assert.ok(!await r.isVisible('#collection')&&!await r.isVisible('#reveal'))
  await r.waitForFunction(()=>+document.getElementById('showSeek').value>1)
  await r.tap('#theatre')
  const held=await r.inputValue('#showSeek')
  await r.waitForTimeout(140)
  assert.equal(await r.inputValue('#showSeek'),held)
  assert.deepEqual(await frameDigest(r,false),frames)
  await r.tap('#openShare')
  assert.ok(!await r.isVisible('#shapeThumb'))
  assert.equal(await r.inputValue('#demoUrl'),url)
  await r.tap('#shareClose')
  assert.deepEqual(requests,[local+'?from=timeline'])
  await r.tap('#writeText');await r.waitForSelector('#imagePane')
  assert.ok(await r.isDisabled('#shareShape'))
  for(const bad of [hash.slice(0,-3),hash.slice(0,9)+(hash[9]==='A'?'B':'A')+hash.slice(10),'#p='+'A'.repeat(800)]){
    await r.goto(local+'?from=timeline'+bad)
    await r.waitForSelector('#invalidLink')
    await r.waitForSelector('#collection')
  }
  await r.context().setOffline(true)
  await r.goto(file+hash)
  await r.waitForSelector('#letterTitle')
  await r.tap('#allDemos');await r.waitForSelector('#collection')
  assert.equal(new URL(r.url()).hash,'')
  await r.goBack();await r.waitForSelector('#letterTitle')
  await p.close();await r.close()
  console.log('PASS picture share · 240 frames, private source, damage, back and offline',native?'image':'drawing')
}

async function run(){
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  local='http://127.0.0.1:'+server.address().port+'/NoiseGlyph/'
  const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined})
  try{
    for(const native of [false,true]){
      const p=await device(b,390,780,native?iphone:android+wx,native?'native':'legacy')
      await pictures(b,native)
      await letters(b,native)
      await sharing(p,native)
      await film(p,native)
      await p.close()
    }
    const p=await device(b,320,640,iphone+wx)
    await p.goto(local+'?demo=unknown')
    assert.equal(await p.getAttribute('#gallery [aria-pressed=true]','data-art'),'0')
    for(const [width,height] of [[320,640],[360,720],[393,803],[430,843],[768,1024],[812,375],[932,430]]){
      await p.setViewportSize({width,height})
      for(const id of ['editorTab','checkTab','exploreTab']){
        await p.tap('#'+id);await layout(p)
      }
      for(const id of ['openShare','remix','reveal']){
        const box=await p.locator('#'+id).boundingBox()
        assert.ok(box.height>=39&&box.x+box.width<=width+1,JSON.stringify({width,id,box}))
      }
      await p.tap('#openShare');await layout(p);await p.tap('#shareClose')
    }
    console.log('PASS 7 portrait, tablet and landscape sizes')
    await p.setViewportSize({width:390,height:760})
    for(const name of ['index.html','NoiseGlyph-AI.html']){
      await p.goto(local+name+'?demo=gallop')
      const pending=p.waitForEvent('download')
      await p.tap('#getHTML')
      const d=await pending
      assert.equal(d.suggestedFilename(),name)
      const save=join(tmp,name);await d.saveAs(save)
      assert.ok(readFileSync(save).equals(readFileSync(join(__dirname,name))))
      await p.context().setOffline(true)
      await p.goto(pathToFileURL(save).href)
      await p.waitForFunction(()=>+document.getElementById('showSeek').value>1)
      assert.equal(await p.isVisible('#getHTML'),false)
      await p.tap('#openShare');assert.equal(await p.inputValue('#demoUrl'),pages+'?demo=gallop')
      await p.context().setOffline(false)
    }
    assert.deepEqual(errors,[])
    console.log('PASS exact HTML downloads, offline reopen and sharing, no external requests')
  }finally{await b.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{server.close();rmSync(tmp,{recursive:true,force:true})})

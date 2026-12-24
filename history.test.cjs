// NoiseGlyph 2.0 browser regression, intentionally retaining the old CLI name.
// Playwright + Chromium; --firefox also checks Firefox. --wechat runs libx264
// locally, never sends a message. All browser storage is temporary.
const {chromium,firefox}=require('playwright')
const assert=require('node:assert/strict')
const {createHash}=require('node:crypto')
const {readFileSync,mkdtempSync,mkdirSync,rmSync}=require('node:fs')
const {execFileSync}=require('node:child_process')
const {tmpdir}=require('node:os')
const {join,resolve}=require('node:path')
const {pathToFileURL}=require('node:url')
const tmp=mkdtempSync(join(tmpdir(),'ng2-'))
const output=process.env.NG_RESULTS?resolve(process.env.NG_RESULTS):tmp
mkdirSync(output,{recursive:true})
const app=name=>pathToFileURL(join(__dirname,name)).href
const flag=name=>process.argv.includes('--'+name)
const options={offline:true,acceptDownloads:true,viewport:{width:1366,height:900},reducedMotion:'reduce'}
const launchOptions={executablePath:process.env.CHROMIUM_PATH||undefined}
const errors=[]
async function tab(browser,ai=false){
  const p=await browser.newPage(options)
  p.setDefaultTimeout(28000)
  p.on('pageerror',e=>{errors.push(e.message);console.log(e.message)})
  p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())})
  await p.goto(app(ai?'NoiseGlyph-AI.html':'index.html'))
  return p
}
async function save(p,id,path){
  const [d]=await Promise.all([p.waitForEvent('download',{timeout:70000}),p.click('#'+id)])
  await d.saveAs(path)
}
async function desktop(browser,ai){
  const p=await tab(browser,ai),click=id=>p.click('#'+id)
  const counts=await p.evaluate(()=>{
    const ids=[...document.querySelectorAll('[id]')].map(q=>q.id)
    return [ids.length,new Set(ids).size,!!document.querySelector('#aiModel')]
  })
  assert.equal(counts[0],counts[1]);assert.equal(counts[2],ai)
  for(const width of [320,390,768,1366]){
    await p.setViewportSize({width,height:840})
    for(const id of ['editorTab','checkTab','exploreTab']){
      await click(id)
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),id+': '+width)
    }
  }
  await click('tryPause')
  await p.waitForFunction(()=>+document.getElementById('showSeek').value>0)
  await click('tryPause')
  await click('editorTab')
  await p.fill('#words','风起 2.0')
  await p.waitForFunction(()=>document.getElementById('draftState').textContent==='已保留最近草稿')
  await click('workMenu')
  const file=join(tmp,'draft.nglyph')
  await save(p,'projectSave',file)
  await p.reload()
  await click('editorTab');await click('resumeDraft')
  await p.waitForFunction(()=>document.getElementById('words').value==='风起 2.0')
  await p.fill('#words','another work')
  await click('workMenu')
  await p.setInputFiles('#projectFile',join(__dirname,'crossing-locked.nglyph'))
  await p.locator('#filesMsg').filter({hasText:/版本|旧版/}).waitFor()
  assert.equal(await p.inputValue('#words'),'another work')
  await p.setInputFiles('#projectFile',file)
  await p.waitForSelector('#files',{state:'hidden'})
  assert.equal(await p.inputValue('#words'),'风起 2.0')
  await click('workMenu');await p.uncheck('#autoDraft')
  p.once('dialog',d=>d.accept());await click('deleteDraft')
  await p.getByText('草稿已清除',{exact:true}).waitFor()
  await p.reload();await click('editorTab')
  assert.equal(await p.isVisible('#resumeDraft'),false)
  await click('workMenu');assert.equal(await p.isChecked('#autoDraft'),false)
  await p.setInputFiles('#projectFile',join(__dirname,'crossing.nglyph'))
  await p.waitForSelector('#files',{state:'hidden'})
  assert.equal(await p.isEnabled('#editClip'),ai)
  if(ai){
    await click('editClip')
    await p.waitForSelector('#fixOpen:not(:disabled)')
    await click('fixOpen');await p.waitForSelector('#repairDialog[open]')
    await click('fixCancel');await click('clipCancel')
  }
  if(browser.browserType()===chromium){
    await p.click('[data-source="clip"]')
    await p.setInputFiles('#clipFile',join(__dirname,'koi.gif'))
    await p.waitForSelector('#clipApply:not(:disabled)')
    await click('clipApply');await p.waitForSelector('#export:not(:disabled)')
    await click('checkTab');await click('labTab');await click('labSample')
    await p.locator('#labResult').waitFor({timeout:65000})
    assert.match(await p.textContent('#labDecision'),/推荐 [CD]/)
    await click('labApply')
    await p.waitForSelector('#createMain:visible')
  }
  console.log('PASS',browser.browserType().name(),ai?'AI':'standard','mobile, navigation, file, one draft, legacy boundaries')
  await p.close()
}
async function audit(p,name,master,height){
  const rate=height===720?'1500k':'500k',stem=join(output,name+'-'+height)
  execFileSync('ffmpeg',['-v','error','-y','-i',master,'-an','-vf','scale=-2:'+height,
    '-c:v','libx264','-threads','1','-r','30','-g','60','-b:v',rate,'-minrate',rate,
    '-maxrate',rate,'-bufsize',rate,'-x264-params','nal-hrd=cbr:sync-lookahead=0','-movflags','+faststart',stem+'.mp4'])
  const video=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json',stem+'.mp4'])).streams
  assert.equal(video.length,1)
  assert.deepEqual(['codec_name','height','nb_frames','r_frame_rate'].map(k=>video[0][k]),['h264',height,'240','30/1'])
  await p.click('#checkTab')
  await p.setInputFiles('#fileInput',stem+'.mp4')
  await p.waitForSelector('#saveRows:not(:disabled)',{timeout:75000})
  await p.setInputFiles('#refInput',master)
  await p.waitForSelector('#working',{state:'hidden',timeout:75000})
  assert.match(await p.textContent('#basis'),/原片对照/,await p.textContent('#caution'))
  await save(p,'saveRows',stem+'.csv')
  const rows=readFileSync(stem+'.csv','utf8').trim().split(/\r?\n/)
  const fields=rows.shift().split(',')
  const col=k=>rows.map(r=>r.split(',')[fields.indexOf(k)])
  assert.equal(rows.length,240)
  assert.ok(col('逐帧方式').every(v=>v==='逐帧解码'))
  const peak=Math.max(...col('风险倍数').map(Number))
  const risk=col('风险倍数').filter(n=>+n>=1).length
  const contrast=+col('全片反差保留率%')[0],dice=+col('轮廓重合率%')[0]
  const mbps=+col('视频码率Mbps')[0]
  console.log(name,height,{risk,peak,contrast,dice,mbps})
  if(height===720)assert.ok(peak<1&&contrast>90&&dice>85&&Math.abs(mbps-1.5)<.1)
  return {risk,peak,contrast,dice,mbps}
}
// Compare all 13,824,000 binary cells per work, without sending 240
// full canvases over the Playwright connection. Use the real scrubber.
async function checkGallery(p,master){
  const data=execFileSync('ffmpeg',['-v','error','-i',master,'-vf','scale=320:180:flags=area','-pix_fmt','gray','-f','rawvideo','-'],{maxBuffer:1<<25})
  const raw=data.map(x=>x>127?1:0)
  assert.equal(raw.length,240*57600)
  const stamp=createHash('sha256').update(raw).digest('hex')
  const galleryDigest=await p.evaluate(async()=>{
    const bar=document.getElementById('showSeek')
    const ctx=document.getElementById('theatre').getContext('2d')
    const dst=new Uint8Array(240*57600)
    for(let k=0;k<240;k++){
      bar.value=k;bar.oninput()
      const d=ctx.getImageData(0,0,320,180).data
      for(let j=0;j<57600;j++)dst[k*57600+j]=+(d[4*j]>127)
    }
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',dst)),n=>n.toString(16).padStart(2,'0')).join('')
  })
  assert.equal(galleryDigest,stamp,'Demo frame grid differs from decoded MP4')
}
async function artwork(browser,i){
  const name=['gallop','koi','type'][i],p=await tab(browser)
  const click=id=>p.click('#'+id)
  const pixels=id=>p.locator('#'+id).evaluate(c=>c.toDataURL())
  await p.click('[data-art="'+i+'"]')
  const original=await pixels('theatre')
  await click('reveal');assert.ok(original!==await pixels('theatre'))
  await click('reveal');assert.ok(original===await pixels('theatre'))
  await p.locator('#showSeek').press('ArrowRight')
  const second=await pixels('theatre')
  assert.ok(original!==second)
  await click('remix');assert.ok(second===await pixels('screen'),name+' editor and gallery mismatched')
  await click('prev');assert.ok(original===await pixels('screen'))
  const master=join(output,name+'.mp4')
  await save(p,'export',master)
  const video=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json',master])).streams
  assert.equal(video.length,1)
  const q=video[0]
  assert.deepEqual([q.width,q.height,q.nb_frames,q.r_frame_rate,+q.duration],[1280,720,'240','30/1',8])
  await p.click('#exploreTab')
  await checkGallery(p,master)
  console.log('PASS 240 preview frames, reveal, export',name,q.bit_rate)
  if(flag('wechat')){
    await audit(p,name,master,720)
    if(i===2){
      await p.setInputFiles('#refInput',join(output,'koi.mp4'))
      await p.waitForSelector('#working',{state:'hidden',timeout:75000})
      assert.doesNotMatch(await p.textContent('#basis'),/原片对照/)
      assert.match(await p.textContent('#caution'),/不匹配/)
      console.log('PASS rejects incorrect reference')
    }
    if(flag('stress')){
      await p.reload();await p.click('[data-art="'+i+'"]');await click('remix')
      await audit(p,name,master,360)
    }
  }
  await p.close()
}
// Use a second, independent encoder to test the browser's recommendation.
async function autoTune(browser,i){
  const name=['gallop','koi','type'][i]+'-tuned',p=await tab(browser)
  await p.click('[data-art="'+i+'"]')
  await p.click('#remix')
  await p.click('#optimize')
  await p.selectOption('#targetProfile','stress')
  await p.click('#runTune')
  await p.waitForSelector('#applyTune:visible',{timeout:240000})
  const state=await p.textContent('#tuneState')
  console.log(name,state,(await p.innerText('#doneChoices')).split('\n')[0])
  assert.equal(await p.getAttribute('#tuneState','data-fit'),'pass',state)
  await p.click('#applyTune')
  const master=join(output,name+'.mp4')
  await save(p,'export',master)
  const result=await audit(p,name,master,360)
  assert.ok(result.peak<1 && result.contrast>=80 && result.dice>=90)
  await p.close()
}
// The imported clip has two fish crossing in front of a moving camera.
// Exercise the inline WASM worker on file://, without an existing project.
async function freshTracking(browser){
  const p=await tab(browser,true)
  await p.click('#remix')
  await p.click('[data-source="clip"]')
  await p.setInputFiles('#clipFile',join(__dirname,'crossing.mp4'))
  await p.click('#aiMany')
  await p.waitForSelector('#clipOriginal.targeting')
  await p.locator('#clipScrub').press('Home')
  const {width,height}=await p.locator('#clipOriginal').boundingBox()
  for(const [x,y] of [[74,90],[255,84]]){
    await p.click('#clipOriginal',{position:{x:width*x/320,y:height*y/180}})
  }
  await p.click('#groupRun')
  await p.waitForSelector('#fixOpen:visible:not(:disabled)',{timeout:180000})
  assert.match(await p.textContent('#clipMessage'),/双向跟踪 2 个主体/)
  await p.click('#clipApply')
  await p.waitForSelector('#export:not(:disabled)')
  assert.match(await p.textContent('#clipFacts'),/多主体跟踪 × 2/)
  console.log('PASS local AI worker · fresh two-subject tracking')
  await p.close()
}
async function run(){
  const browser=await chromium.launch(launchOptions)
  try{
    if(flag('tracking'))await freshTracking(browser)
    if(flag('tune')) for(const i of [0,1,2])await autoTune(browser,i)
    if(!flag('ui-only')){
      for(const i of [0,1,2])await artwork(browser,i)
    }
    if(!flag('media-only')){
      await desktop(browser,false);await desktop(browser,true)
    }
  }finally{await browser.close()}
  if(flag('firefox')){
    const fx=await firefox.launch()
    try{await desktop(fx,false)}finally{await fx.close()}
  }
  assert.deepEqual(errors,[])
  console.log('PASS offline · no HTTP requests, no uncaught errors')
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>rmSync(tmp,{recursive:true,force:true}))

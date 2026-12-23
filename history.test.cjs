// Optional browser regression. Run with Playwright and its Chromium installed.
// Only the isolated, temporary browser launched below is terminated abruptly.
const {chromium}=require('playwright')
const {mkdtempSync,rmSync,readFileSync,copyFileSync,mkdirSync}=require('node:fs')
const {tmpdir}=require('node:os')
const {join,resolve}=require('node:path')
const {pathToFileURL}=require('node:url')
const assert=require('node:assert/strict')
const {execFileSync}=require('node:child_process')

async function test(){
  const dir=mkdtempSync(join(tmpdir(),'ng-history-'))
  const out=process.env.HISTORY_RESULTS?resolve(process.env.HISTORY_RESULTS):dir
  mkdirSync(out,{recursive:true})
  const errors=[],requests=[]
  const input=join(dir,'fish.nglyph')
  copyFileSync(join(__dirname,'crossing.nglyph'),input)
  let ctx,page,workers=0
  const el=id=>page.locator('#'+id)
  const click=id=>el(id).click()
  const text=id=>el(id).textContent()
  const visible=id=>el(id).waitFor({state:'visible'})
  const enabled=id=>visible(id+':not(:disabled)')
  const state=()=>visible('vState[data-state=ok]')
  const shot=async name=>{if(out!==dir)await page.screenshot({path:join(out,name+'.png')})}
  async function launch(){
    ctx=await chromium.launchPersistentContext(join(dir,'profile'),{
      executablePath:process.env.CHROMIUM_PATH||undefined,offline:true,
      acceptDownloads:true,timezoneId:'Asia/Shanghai',viewport:{width:1440,height:980},reducedMotion:'reduce'
    })
    page=ctx.pages()[0]||await ctx.newPage()
    observe()
    await page.goto(pathToFileURL(join(__dirname,'index.html')).href)
  }
  function observe(){
    page.setDefaultTimeout(16000)
    page.on('worker',()=>workers++)
    page.on('pageerror',e=>errors.push(e.message))
    page.on('request',r=>{if(/^https?:/.test(r.url()))requests.push(r.url())})
  }
  async function interrupt(){
    // Kill only the browser we own. Do not dispatch pagehide or rely on a
    // normal close to persist a pending write.
    const session=await ctx.newCDPSession(page)
    const ended=ctx.waitForEvent('close',{timeout:12000})
    void session.send('Browser.crash').catch(()=>{})
    await ended;console.log('Test browser exited')
    await launch()
    await visible('recoverNow')
  }
  async function download(id,name){
    const [d]=await Promise.all([page.waitForEvent('download',{timeout:50000}),click(id)])
    await d.saveAs(join(out,name))
    return readFileSync(join(out,name))
  }
  async function audit(stem){
    if(!process.argv.includes('--wechat'))return
    const source=join(out,stem+'.mp4'),target=join(out,stem+'-wechat.mp4')
    execFileSync('ffmpeg',['-v','error','-y','-i',source,'-an','-c:v','libx264','-threads','1',
      '-r','30','-g','60','-b:v','1500k','-minrate','1500k','-maxrate','1500k','-bufsize','1500k',
      '-x264-params','nal-hrd=cbr:sync-lookahead=0','-movflags','+faststart',target])
    // Read the last committed snapshot in a separate tab, so the A/B test
    // cannot use an in-memory export as its reference mask by accident.
    const editor=page
    page=await ctx.newPage()
    try{
      observe()
      await page.goto(pathToFileURL(join(__dirname,'index.html')).href)
      await visible('recoverNow');await click('recoverNow');await visible('editClip')
      await click('checkTab')
      await el('fileInput').setInputFiles(target)
      await el('saveRows:not(:disabled)').waitFor({state:'visible',timeout:60000})
      await el('refInput').setInputFiles(source)
      await page.getByText(/已对照原片。使用与视频匹配的本机逐帧轮廓/).first().waitFor({timeout:60000})
      const csv=(await download('saveRows',stem+'.csv')).toString('utf8').trim().split(/\r?\n/)
      const names=csv.shift().split(',')
      assert.equal(csv.length,240)
      const values=name=>csv.map(line=>line.split(',')[names.indexOf(name)])
      assert.ok(values('逐帧方式').every(v=>v==='逐帧解码'))
      assert.ok(values('平均帧率').every(v=>+v===30))
      assert.ok(values('分辨率').every(v=>v==='1280×720'))
      const peak=Math.max(...values('风险倍数').map(Number))
      const rate=+values('视频码率Mbps')[0],contrast=+values('全片反差保留率%')[0],dice=+values('轮廓重合率%')[0]
      console.log(stem,{peak,rate,contrast,dice})
      assert.ok(peak<1&&Math.abs(rate-1.5)<.1&&contrast>90&&dice>85)
    }finally{await page.close();page=editor}
  }
  async function history(){
    await click('vOpen');await enabled('vRestore')
  }
  async function choose(label){
    const b=el('vList').getByRole('button').filter({hasText:label}).first()
    await b.click();await enabled('vRestore')
    assert.equal(await b.getAttribute('aria-pressed'),'true')
  }
  async function restore(){
    await click('vRestore');await click('vYes')
    await el('versions').waitFor({state:'hidden'})
  }
  try{
    await launch()
    await el('projectFile').setInputFiles(input)
    await enabled('projectAction');await click('projectAction');await state()
    assert.match(await text('vState'),/已自动保存/)
    rmSync(input)
    const base=await download('export','original.mp4')
    await history()
    await el('vTitle').fill('双鱼 · 调参后')
    await click('vKeep');await enabled('vRestore')
    await click('vClose')
    await click('up');await el('size').press('Home')
    await click('swatches [data-style="counter"]')
    await state()
    const alternate=await download('export','alternate.mp4')
    assert.ok(!base.equals(alternate))
    console.log('Two distinct offline exports',base.length,alternate.length)
    await interrupt()
    await shot('resume')
    await click('recoverNow');await visible('editClip')
    assert.equal(await el('size').inputValue(),'55')
    assert.equal(await el('up').getAttribute('aria-pressed'),'true')
    assert.ok(alternate.equals(await download('export','restarted.mp4')))
    await audit('restarted')
    await history()
    await choose('双鱼 · 调参后')
    await click('vPlay')
    await page.waitForFunction(()=>+document.querySelector('#vSeek').value>30)
    await click('vPlay')
    await el('vSeek').press('Home');await click('vMask')
    await shot('compare')
    await click('vDiff');await el('vSeek').press('End')
    assert.match(await text('vPixels'),/[1-9]\d* 格/)
    assert.equal(await text('vTime'),'240 / 240')
    await shot('diff')
    if(out!==dir)await el('versions').screenshot({path:join(out,'versions.png')})
    // Both menus can select past versions independently of the live work.
    await el('vA').selectOption(await el('vList button').first().getAttribute('data-id'))
    await page.waitForFunction(()=>document.querySelector('#vInfoA').textContent.includes('55%'))
    assert.match(await text('vInfoB'),/105%/)
    await el('vA').selectOption('live')
    for(const width of [320,390,768,1024]){
      await page.setViewportSize({width,height:820})
      assert.ok(await el('versions').evaluate(d=>d.scrollWidth<=d.clientWidth+1),'Overflow at '+width)
      if(width===390)await shot('mobile')
    }
    await page.setViewportSize({width:1440,height:980})
    const portable=await download('vExport','from-history.nglyph')
    const source=readFileSync(join(__dirname,'crossing.mp4'))
    assert.ok(portable.subarray(-source.length-4,-4).equals(source))
    await restore()
    assert.ok(base.equals(await download('export','restored.mp4')))
    await audit('restored')
    await history();await choose('回退前');await restore()
    assert.ok(alternate.equals(await download('export','undo.mp4')))
    console.log('PASS abrupt exit, synced preview, portable backup, rollback and undo rollback')
    await click('editClip');await enabled('fixOpen');await click('fixOpen')
    await enabled('fixRemove')
    await click('fixRemove')
    await state()
    assert.match(await text('vState'),/已自动保存/)
    await interrupt()
    assert.match(await text('recoverText'),/纠错草稿/)
    await click('recoverNow');await visible('editClip')
    await click('editClip');await enabled('fixOpen')
    assert.doesNotMatch(await text('clipMessage'),/已修正 1 个关键帧/)
    await click('fixOpen')
    assert.ok(await el('fixRemove').isDisabled())
    await click('fixCancel');await click('clipCancel')
    assert.equal(workers,0)
    console.log('PASS interrupted brush draft, original removed, no inference')
    await history();await choose('双鱼 · 调参后')
    await click('vDelete');await click('vNo')
    assert.match(await text('vList'),/双鱼 · 调参后/)
    await click('vClose')
    // A reload before pressing Start should revive both original frame picks.
    await el('clipFile').setInputFiles(join(__dirname,'crossing.mp4'))
    await click('aiMany');await enabled('clipScrub')
    await el('clipScrub').press('Home')
    const rect=await el('clipOriginal').boundingBox()
    for(const [x,y] of [[74,90],[255,84]]){
      await page.mouse.click(rect.x+rect.width*x/320,rect.y+rect.height*y/180)
    }
    await enabled('groupRun')
    await state()
    await page.reload()
    await visible('recoverNow');assert.match(await text('recoverText'),/点选草稿/)
    await click('recoverNow');await enabled('groupRun')
    assert.equal(workers,0)
    await click('clipCancel')
    console.log('PASS unfinished selections restored before tracking')
    for(let i=0;i<34;i++){
      await click('kindBar [data-kind="'+(i%2?'horse':'text')+'"]')
      await click('shuffle')
    }
    await history()
    assert.equal(await el('vList button').count(),31)
    await choose('双鱼 · 调参后')
    assert.match(await text('vInfoB'),/2 个主体/)
    await click('vDelete');await click('vYes');await enabled('vClose')
    assert.equal(await el('vList button').count(),30)
    assert.doesNotMatch(await text('vList'),/双鱼 · 调参后/)
    // Fail a write inside the transaction, without filling the real disk.
    await page.evaluate(()=>{
      const add=IDBObjectStore.prototype.add
      IDBObjectStore.prototype.add=function(){
        IDBObjectStore.prototype.add=add
        throw new DOMException('Test quota','QuotaExceededError')
      }
    })
    await click('vKeep');await enabled('vClose')
    assert.match(await text('vNotice'),/空间不足/)
    await click('vClose');await history()
    assert.equal(await el('vList button').count(),30)
    console.log('PASS rolling limit, named retention, deletion and simulated quota error')
    await click('autoKeep')
    await click('vClear');await click('vYes');await enabled('vClose')
    assert.match(await text('vCount'),/^0 个版本/)
    await click('vClose')
    await click('shuffle')
    await page.reload()
    await visible('vState[data-state=off]')
    await click('vOpen');await enabled('vClose')
    assert.match(await text('vCount'),/^0 个版本/)
    assert.ok(!await el('autoKeep').isChecked())
    assert.deepEqual(errors,[]);assert.deepEqual(requests,[])
    console.log('PASS cancel delete, clear, pause across restarts, zero network requests')
    await click('autoKeep');await click('vClose')
    await click('kindBar [data-kind="paint"]');await click('openPad')
    const pad=await el('board').boundingBox()
    await page.mouse.move(pad.x+.3*pad.width,pad.y+.3*pad.height)
    await page.mouse.down()
    await page.mouse.move(pad.x+.7*pad.width,pad.y+.7*pad.height,{steps:12})
    await page.mouse.up()
    await state()
    await page.reload();await visible('recoverNow')
    assert.match(await text('recoverText'),/画板草稿/)
    await click('recoverNow');await click('openPad')
    assert.ok(await el('undo').isEnabled())
    await click('padDone')
    await state()
    await history();await choose('应用手绘');await click('vDiff')
    assert.match(await text('vPixels'),/相差 0 格/)
    assert.deepEqual(errors,[]);assert.deepEqual(requests,[])
    console.log('PASS editable unsent drawing, zero changed cells against its snapshot')
  }catch(e){
    if(page&&!page.isClosed()){
      await shot('failed')
      for(const k of ['vState','vNotice','vInfoA','vInfoB','recoverText','clipMessage']){
        console.log(k,(await text(k).catch(()=>''))?.slice(0,145))
      }
    }
    console.error(errors)
    throw e
  }finally{
    await ctx?.close().catch(()=>{})
    rmSync(dir,{recursive:true,force:true})
  }
}
test().catch(e=>{console.error(e);process.exitCode=1})

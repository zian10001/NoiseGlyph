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
  async function launch(profile='profile',engine=chromium){
    ctx=await engine.launchPersistentContext(join(dir,profile),{
      executablePath:engine===chromium?process.env.CHROMIUM_PATH||undefined:undefined,offline:true,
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
  async function audit(stem,openProtected=null){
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
      if(openProtected)await openProtected()
      else{await visible('recoverNow');await click('recoverNow');await visible('editClip')}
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
  async function testProtected(){
    const password='离线测试 🔐 '+require('node:crypto').randomUUID()
    const other=require('node:crypto').randomUUID()
    const title='双鱼 · 加密迁移测试'
    const sample=join(__dirname,'crossing-history.nglyph'),archive=join(dir,'encrypted.nglyph')
    const chosen=label=>el('packList').locator('label').filter({hasText:label}).first().locator('input')
    const waitStatus=msg=>page.waitForFunction(m=>document.querySelector('#projectStatus').textContent.includes(m),msg)
    const closed=()=>el('projectDialog').waitFor({state:'hidden'})
    async function fresh(name,engine=chromium){
      await ctx.close();await launch(name,engine)
    }
    async function pick(file){
      await el('projectFile').setInputFiles(file)
      await enabled('projectAction')
    }
    async function apply(){
      await click('projectAction');await closed();await state()
    }
    async function unlock(file,secret){
      await pick(file);await visible('projectPassword')
      assert.equal(await text('projectInfo').then(s=>s.includes('双鱼')),false)
      assert.equal(await el('packContents .packItem').count(),0)
      await el('projectPassword').fill(secret);await click('projectAction')
      await page.waitForFunction(()=>document.querySelector('#projectHeading').textContent.includes('已解锁'))
      assert.equal(await el('projectPassword').inputValue(),'')
      assert.equal(await el('projectConfirm').inputValue(),'')
    }
    async function enter(secret){
      await el('projectPassword').fill(secret);await el('projectConfirm').fill(secret)
    }
    async function saveLocked(file,secret){
      await enter(secret)
      const [d]=await Promise.all([page.waitForEvent('download'),click('projectAction')])
      assert.match(d.suggestedFilename(),/^NoiseGlyph-\d+\.nglyph$/)
      await d.saveAs(file);await closed()
      const bytes=readFileSync(file)
      assert.equal(bytes[4],3)
      assert.ok(!bytes.includes(title)&&!bytes.includes(secret)&&!bytes.includes('crossing.mp4'))
      assert.ok(!bytes.includes(readFileSync(join(__dirname,'crossing.mp4')).subarray(0,60)))
      return bytes
    }
    async function sizes(name){
      for(const width of [320,390,768]){
        await page.setViewportSize({width,height:820})
        assert.ok(await el('projectDialog').evaluate(d=>d.scrollWidth<=d.clientWidth+1),'Overflow at '+width)
        if(width===390)await shot('mobile-'+name)
      }
      await page.setViewportSize({width:1440,height:980})
      if(out!==dir)await el('projectDialog').screenshot({path:join(out,name+'.png')})
    }
    // Inspect only the temporary test profile's application stores.
    async function storage(){
      return page.evaluate(async()=>{
        const db=await new Promise((resolve,reject)=>{
          const req=indexedDB.open('NoiseGlyph.history.v1:'+location.pathname,1)
          req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)
        })
        const counts=await Promise.all(['versions','media'].map(name=>new Promise((resolve,reject)=>{
          const req=db.transaction(name).objectStore(name).count()
          req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)
        })))
        db.close()
        return {counts,local:JSON.stringify(localStorage),session:JSON.stringify(sessionStorage)}
      })
    }
    await launch()
    await pick(sample);await apply()
    const original=await download('export','before.mp4')
    await click('projectSave');await el('projectTitle').fill(title)
    await click('packPicker summary')
    await chosen('双鱼原版').check();await chosen('保存修正').check()
    await click('packReview');await click('lockFile')
    assert.equal(await el('projectPassword').getAttribute('type'),'password')
    await click('showSecret')
    assert.equal(await el('projectPassword').getAttribute('type'),'text')
    await click('showSecret');await sizes('protect')
    await enter('short');await click('projectAction');await waitStatus('至少 8')
    await enter(password);await el('projectConfirm').fill(other);await click('projectAction');await waitStatus('不一致')
    const bytes=await saveLocked(archive,password)
    assert.equal(bytes.length,bytes.readUInt32LE(8)+64)
    assert.ok(bytes.length<readFileSync(sample).length*1.02)
    console.log('PASS encrypted export, selected history and validation, bytes',bytes.length)
    await fresh('protected')
    await click('vOpen');await enabled('vKeep');await el('vTitle').fill('原有奔马')
    await click('vKeep');await enabled('vClose');await click('vClose')
    const baseline=await storage()
    assert.deepEqual(baseline.counts,[1,0])
    const bad=Buffer.from(bytes);bad[bad.length-1]^=1
    await pick({name:'bad.nglyph',mimeType:'application/octet-stream',buffer:bad})
    await el('projectPassword').fill(password);await click('projectAction');await waitStatus('密码错误或文件已损坏')
    assert.equal(await el('editClip').isVisible(),false)
    await click('projectCancel');await pick(archive);await sizes('unlock')
    await el('projectPassword').fill(other);await click('projectAction');await waitStatus('密码错误或文件已损坏')
    assert.equal(await el('projectPassword').inputValue(),'')
    assert.equal(await el('packContents .packItem').count(),0)
    await el('projectPassword').fill(password);await el('projectPassword').press('Enter')
    await visible('packImport')
    assert.equal(await el('packContents .packItem').count(),2)
    await click('projectCancel')
    assert.deepEqual(await storage(),baseline)
    await pick(archive);await el('projectPassword').fill(password)
    await page.evaluate(()=>{
      document.querySelector('#projectAction').click()
      document.querySelector('#projectCancel').click()
    })
    await closed()
    assert.deepEqual(await storage(),baseline)
    await unlock(archive,password);await sizes('unlocked');await apply()
    await visible('tempNotice')
    assert.equal(await el('size').inputValue(),'55')
    assert.ok(original.equals(await download('export','decrypted.mp4')))
    await audit('decrypted',async()=>{await unlock(archive,password);await apply()})
    await history()
    assert.equal(await el('vList button').count(),3)
    assert.doesNotMatch(await text('vList'),/原有奔马/)
    await choose('保存修正');assert.match(await text('vInfoB'),/0 处修正/)
    await choose('双鱼原版');await click('vDiff');await el('vSeek').press('End')
    assert.match(await text('vPixels'),/[1-9]\d* 格/)
    await click('vExport');await visible('projectConfirm')
    assert.equal(await el('lockFile').isChecked(),true)
    const single=join(dir,'single.nglyph')
    await saveLocked(single,other)
    await restore()
    const base=await download('export','rollback.mp4')
    assert.ok(!base.equals(original))
    await audit('rollback',async()=>{await unlock(single,other);await apply()})
    await history();await choose('回退前');await restore()
    assert.ok(original.equals(await download('export','undo.mp4')))
    await click('editClip');await enabled('fixOpen');await click('fixOpen')
    await enabled('fixRemove');await click('fixRemove')
    await enabled('fixSave');await click('fixSave');await enabled('clipApply')
    await click('clipApply');await state()
    await click('projectSave')
    assert.equal(await el('lockFile').isChecked(),true)
    assert.equal(await el('projectPassword').inputValue(),'')
    await click('packPicker summary');await chosen('双鱼原版').check()
    const edited=join(dir,'edited.nglyph')
    await saveLocked(edited,other)
    assert.deepEqual(await storage(),baseline)
    await page.reload();await visible('recoverNow')
    assert.match(await text('recoverText'),/原有奔马/)
    assert.deepEqual(await storage(),baseline)
    console.log('PASS wrong password, damage, retry, cancel, isolated history, brush edits, rollback and re-encryption')
    if(process.argv.includes('--firefox')){
      await fresh('firefox-protected',require('playwright').firefox)
      await unlock(archive,password);await apply();await history();await choose('双鱼原版')
      await click('vDiff');assert.match(await text('vPixels'),/[1-9]\d* 格/)
      await restore();assert.ok(base.equals(await download('export','firefox.mp4')))
      await unlock(edited,other);await apply();await history();await choose('双鱼原版')
      assert.match(await text('vInfoA'),/0 处修正/);assert.match(await text('vInfoB'),/1 处修正/)
      await click('vClose');await click('projectSave')
      const back=join(dir,'back.nglyph')
      await saveLocked(back,password)
      await fresh('back')
      await unlock(back,password);await apply();await history()
      assert.match(await text('vInfoA'),/0 处修正/)
      console.log('PASS Chromium → Firefox → Chromium, independent password and version selection')
    }
    await fresh('private-start')
    await click('vOpen');await enabled('startTemp')
    const empty=await storage()
    await click('startTemp');await click('vNo')
    assert.equal(await el('tempNotice').isVisible(),false)
    await enabled('startTemp');await click('startTemp');await click('vYes');await visible('tempNotice')
    await pick(sample);await apply();await history();await choose('双鱼原版')
    await click('vClose');await click('projectSave')
    assert.ok(await el('lockFile').isChecked())
    await click('lockFile')
    assert.match(await text('projectAction'),/未加密/)
    await click('lockFile');await enter(password)
    await page.evaluate(()=>{
      document.querySelector('#projectAction').click()
      document.querySelector('#projectCancel').click()
    })
    await closed()
    assert.deepEqual(await storage(),empty)
    await unlock(join(__dirname,'crossing-locked.nglyph'),'NoiseGlyph-Demo')
    await click('packInclude');await apply()
    await history();assert.equal(await el('vList button').count(),1)
    await click('vClose');assert.deepEqual(await storage(),empty)
    await page.evaluate(()=>Object.defineProperty(window.crypto,'subtle',{value:undefined,configurable:true}))
    await click('projectSave');await enter(password);await click('projectAction')
    await waitStatus('不支持 Web Crypto')
    assert.ok(await el('lockFile').isChecked())
    await click('projectCancel')
    console.log('PASS temporary editing before import, cancellation, current only and unsupported crypto')
    assert.equal(workers,0)
    assert.deepEqual(errors,[]);assert.deepEqual(requests,[])
    console.log('PASS offline, zero tracking workers and network requests')
  }
  async function testPortable(){
    const pack=join(out,'crossing-history.nglyph')
    const pick=label=>el('packList').locator('label').filter({hasText:label}).first().locator('input')
    async function save(name){
      await click('projectSave')
      await el('projectTitle').fill('双鱼试验')
      const data=await download('projectAction',name+'.nglyph')
      assert.equal(data[4],1)
      await state()
      return data
    }
    async function open(file){
      await el('projectFile').setInputFiles(file)
      await enabled('projectAction')
    }
    async function accept(){
      await click('projectAction');await el('projectDialog').waitFor({state:'hidden'});await visible('vState:not([data-state=busy])')
    }
    async function keep(name){
      await el('vTitle').fill(name);await click('vKeep');await enabled('vRestore')
    }
    async function fresh(name,engine=chromium){
      await ctx.close()
      await launch(name,engine)
      assert.equal(await el('recoverBar').isVisible(),false)
    }
    async function sizes(){
      for(const width of [320,390,768]){
        await page.setViewportSize({width,height:820})
        assert.ok(await el('projectDialog').evaluate(d=>d.scrollWidth<=d.clientWidth+1),'Overflow at '+width)
        if(width===390)await shot('mobile-'+(await el('packImport').isVisible()?'import':'selection'))
      }
      await page.setViewportSize({width:1440,height:980})
    }
    await launch()
    await click('vOpen');await enabled('vKeep');await keep('不带走的作品');await click('vClose')
    await open(input);await accept()
    rmSync(input)
    const base=await download('export','before-base.mp4')
    await history();await keep('双鱼原版');await click('vClose')
    const v1=await save('original')
    await click('editClip');await enabled('fixOpen');await click('fixOpen')
    await enabled('fixRemove');await click('fixRemove')
    await enabled('fixSave');await click('fixSave');await enabled('clipApply')
    await click('clipApply');await state()
    const v2=await save('no-brush')
    await history();await choose('双鱼原版');await restore()
    await click('up');await el('size').press('Home');await click('swatches [data-style="counter"]')
    await state()
    const variant=await download('export','before-current.mp4')
    assert.ok(!variant.equals(base))
    const v3=await save('current')
    await click('projectSave');await click('packPicker summary')
    await pick('不带走的作品').waitFor()
    assert.equal(await el('packList input:checked').count(),0)
    await el('packSearch').fill('双鱼原版')
    await click('packNamed')
    assert.equal(await el('packList input:checked').count(),1)
    await click('packClear')
    assert.equal(await el('packList input:checked').count(),0)
    await pick('双鱼原版').check()
    await el('packSearch').fill('保存修正')
    assert.match(await text('packTip'),/1 条隐藏/)
    await pick('保存修正').check()
    await el('packSearch').fill('')
    assert.equal(await el('packList input:checked').count(),2)
    await click('packReview')
    assert.equal(await el('packList label:visible').count(),2)
    await sizes();await shot('selection')
    if(out!==dir)await el('projectDialog').screenshot({path:join(out,'picker.png')})
    const bytes=await download('projectAction','crossing-history.nglyph')
    const separate=v1.length+v2.length+v3.length
    console.log('Three standalone files',v1.length,v2.length,v3.length,'sum',separate,'bundle',bytes.length)
    assert.equal(bytes[4],2)
    assert.ok(bytes.length<separate*.5)
    const src=readFileSync(join(__dirname,'crossing.mp4'))
    assert.equal(bytes.indexOf(src),bytes.length-src.length-4)
    assert.equal(bytes.indexOf(src),bytes.lastIndexOf(src))
    const raw=require('node:zlib').gunzipSync(bytes.subarray(24,24+bytes.readUInt32LE(12)))
    const m=JSON.parse(raw.subarray(0,bytes.readUInt32LE(8)))
    assert.equal(m.media.length,1)
    assert.deepEqual(m.entries.slice(1).map(r=>[r.label,r.keep]),[['双鱼原版',true],['保存修正',false]])
    assert.doesNotMatch(JSON.stringify(m),/不带走的作品/)
    assert.deepEqual(m.entries[0].refs,m.entries[1].refs)
    assert.deepEqual(m.entries[0].refs.slice(0,72),m.entries[2].refs.slice(0,72))
    console.log('Binary planes',m.sizes.length,'references',m.entries.reduce((s,r)=>s+r.refs.length,0))
    await fresh('new-device')
    const bad=Buffer.from(bytes);bad[bad.length-7]^=1
    await el('projectFile').setInputFiles({name:'bad.nglyph',mimeType:'application/octet-stream',buffer:bad})
    await page.waitForFunction(()=>document.querySelector('#projectStatus').textContent.includes('校验失败'))
    assert.equal(await el('projectAction').isVisible(),false)
    await click('projectCancel')
    await open(pack)
    // Abort the asynchronous preparation before the first database write.
    await page.evaluate(()=>{
      document.querySelector('#projectAction').click()
      document.querySelector('#projectCancel').click()
    })
    await el('projectDialog').waitFor({state:'hidden'})
    assert.equal(await el('editClip').isVisible(),false)
    await open(pack);await sizes()
    assert.equal(await el('packContents .packItem').count(),2)
    await shot('import')
    if(out!==dir)await el('projectDialog').screenshot({path:join(out,'importer.png')})
    await click('projectCancel')
    await open(pack);await accept()
    assert.equal(await el('size').inputValue(),'55')
    assert.ok(variant.equals(await download('export','imported.mp4')))
    await audit('imported')
    await history()
    assert.equal(await el('vList button').count(),3)
    assert.doesNotMatch(await text('vList'),/不带走的作品/)
    await choose('保存修正')
    await page.waitForFunction(()=>document.querySelector('#vInfoB').textContent.includes('0 处修正'))
    await choose('双鱼原版');await click('vDiff');await el('vSeek').press('End')
    assert.match(await text('vInfoB'),/1 处修正/)
    assert.match(await text('vPixels'),/[1-9]\d* 格/)
    assert.equal(await text('vTime'),'240 / 240')
    await shot('cross-profile-diff')
    await restore()
    assert.ok(base.equals(await download('export','rollback.mp4')))
    await audit('rollback')
    await history();await choose('回退前');await restore()
    assert.ok(variant.equals(await download('export','undo-rollback.mp4')))
    await open(pack);await accept();await history()
    assert.equal(await el('vList button').filter({hasText:'导入 ·'}).count(),2)
    await click('vClose')
    await page.reload();await visible('recoverNow');await click('recoverNow');await visible('editClip')
    await click('editClip');await enabled('fixOpen');await click('fixOpen');await enabled('fixRemove')
    await click('fixRemove');await enabled('fixSave');await click('fixSave');await enabled('clipApply')
    await click('clipApply');await state();await history();await choose('双鱼原版')
    assert.match(await text('vInfoA'),/0 处修正/)
    assert.match(await text('vInfoB'),/1 处修正/)
    await click('vClose')
    console.log('PASS isolated profile, 240-frame comparison, byte-identical export, rollback, undo, re-import and independent edits')
    await fresh('failure')
    await click('vOpen');await enabled('vKeep');await keep('本机版本')
    await click('autoKeep');await click('vClose')
    await open(pack)
    await page.evaluate(()=>{
      let calls=0
      const add=IDBObjectStore.prototype.add
      IDBObjectStore.prototype.add=function(...args){
        if(++calls===2){
          IDBObjectStore.prototype.add=add
          throw new DOMException('Test quota','QuotaExceededError')
        }
        return add.apply(this,args)
      }
    })
    await click('projectAction')
    await page.waitForFunction(()=>document.querySelector('#projectStatus').textContent.includes('空间不足'))
    assert.equal(await el('editClip').isVisible(),false)
    await click('packInclude');await accept()
    await visible('editClip');await history()
    assert.equal(await el('vList button').count(),1)
    assert.match(await text('vList'),/本机版本/)
    await click('vClose');await open(pack);await accept();await history()
    assert.equal(await el('vList button').count(),3)
    assert.match(await text('vList'),/本机版本/)
    await click('vClose')
    console.log('PASS transaction failure on second insert, local history preserved, current only, autosave off')
    if(process.argv.includes('--firefox')){
      await fresh('firefox',require('playwright').firefox)
      await open(pack);await accept();await history();await choose('双鱼原版');await click('vDiff')
      assert.match(await text('vPixels'),/[1-9]\d* 格/)
      await restore()
      assert.equal(await el('size').inputValue(),'105')
      assert.ok(base.equals(await download('export','firefox-rollback.mp4')))
      await click('down');await el('size').press('Home');await state()
      await page.reload();await visible('recoverNow');await click('recoverNow');await visible('editClip')
      assert.equal(await el('size').inputValue(),'55')
      console.log('PASS Chromium → Firefox, compare, restore, re-export, edit and restart')
    }
    assert.equal(workers,0)
    assert.deepEqual(requests,[]);assert.deepEqual(errors,[])
    console.log('PASS offline, zero tracking workers, zero network requests')
  }
  try{
    if(process.argv.includes('--protected'))return await testProtected()
    if(process.argv.includes('--portable'))return await testPortable()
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
      for(const k of ['vState','vNotice','vInfoA','vInfoB','recoverText','clipMessage','projectStatus','packTip']){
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

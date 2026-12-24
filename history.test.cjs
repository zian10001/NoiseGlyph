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
  async function interrupt(recover='recoverNow'){
    // Kill only the browser we own. Do not dispatch pagehide or rely on a
    // normal close to persist a pending write.
    const session=await ctx.newCDPSession(page)
    const ended=ctx.waitForEvent('close',{timeout:12000})
    void session.send('Browser.crash').catch(()=>{})
    await ended;console.log('Test browser exited')
    await launch()
    await visible(recover)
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
  async function testRecovery(){
    const secret=()=>require('node:crypto').randomUUID()
    const first=secret(),second=secret(),third=secret()
    // Keep secrets, keys and project files out of the results directory.
    const key=join(dir,'initial.ngkey'),replacement=join(dir,'replacement.ngkey')
    const file=join(dir,'original.nglyph'),copy=join(dir,'copy.nglyph')
    const hidden=id=>el(id).waitFor({state:'hidden'})
    const contains=(id,t)=>el(id).filter({hasText:t}).waitFor({state:'visible'})
    const done=()=>hidden('projectDialog')
    async function save(id,path){
      const [d]=await Promise.all([page.waitForEvent('download',{timeout:60000}),click(id)])
      await d.saveAs(path)
    }
    async function generate(id,path){
      await el(id+'Mode').selectOption('new')
      await save(id+'Create',path)
      await visible(id+'Verify')
      if(id==='fileKey'){
        if(out!==dir)await el('projectDialog').screenshot({path:join(out,'recovery-key.png')})
        await el(id+'Check').setInputFiles({name:'incomplete.ngkey',mimeType:'application/octet-stream',
          buffer:readFileSync(path).subarray(0,200)})
        await visible(id+'Hint[data-state=error]')
      }
      await el(id+'Check').setInputFiles(path);await visible(id+'Hint[data-state=ok]')
    }
    async function pick(path){
      await el('projectFile').setInputFiles(path);await enabled('projectAction')
    }
    async function reset(path,next){
      await el('rescueInput').setInputFiles(path)
      await el('nextSecret').fill(next);await el('repeatSecret').fill(next)
    }
    async function reject(path,next){
      await reset(path,next);await click('transferGo')
      await visible('transferStatus[data-error=true]')
      assert.equal(await el('safeRevision option').count(),0)
      assert.equal(await el('nextSecret').inputValue(),'')
      return await text('transferStatus')
    }
    async function resume(){
      await click('safeAccept');await hidden('safeDialog');await visible('safeLock');await visible('editClip')
    }
    async function unlock(password,wrong=null){
      await click('safeResume');await enabled('safeAccept')
      if(wrong){
        await el('safePassword').fill(wrong);await click('safeAccept');await contains('safeStatus',/密码错误/)
        assert.equal(await el('safeRevision option').count(),0)
      }
      await el('safePassword').fill(password);await click('safeAccept');await visible('safeRevision')
      await resume()
    }
    async function layout(id){
      for(const width of [320,390,768,1440]){
        await page.setViewportSize({width,height:width===1440?980:670})
        assert.ok(await el(id).evaluate(e=>e.scrollWidth<=e.clientWidth+1))
      }
    }
    async function encryptedRows(){
      return page.evaluate(async()=>{
        const result=q=>new Promise((resolve,reject)=>{
          q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error)
        })
        const db=await result(indexedDB.open('NoiseGlyph.locked.v1:'+location.pathname))
        const rows=await result(db.transaction('projects').objectStore('projects').getAll())
        db.close()
        if(rows.length!==1)throw Error('Unexpected project count')
        const {id,rev,box}=rows[0]
        return {id,rev,box:box&&Array.from(box),fields:Object.keys(rows[0]).sort()}
      })
    }
    await launch()
    await pick(join(__dirname,'crossing-history.nglyph'));await click('projectAction');await done();await state()
    const original=await download('export','before.mp4')
    await click('projectSave');await click('packPicker summary')
    for(const label of ['双鱼原版','保存修正'])
      await el('packList').locator('label').filter({hasText:label}).first().locator('input').check()
    await click('packPicker summary');await click('lockFile')
    await generate('fileKey',key);await layout('projectDialog')
    await el('projectPassword').fill(first);await el('projectConfirm').fill(first)
    await save('projectAction',file);await done();await visible('safeLock');await state()
    const bytes=readFileSync(file)
    assert.equal(bytes[4],4)
    assert.ok(!bytes.includes(readFileSync(key).subarray(-96,-32)))
    await click('down');await el('size').press('End');await click('swatches [data-style="classic"]')
    await state()
    const modified=await download('export','modified.mp4')
    assert.ok(!original.equals(modified))
    console.log('PASS verified key enrollment, protected archive and local autosave')
    const head=await encryptedRows()
    assert.deepEqual(head.fields,['box','id','index','rev','salt','saved'])
    assert.equal(head.box.length,866)
    assert.ok(Buffer.from(head.box).subarray(0,422).equals(bytes.subarray(48,470)))
    assert.ok(!Buffer.from(head.box).equals(bytes.subarray(48,914)))
    await interrupt('safeResume')
    await click('safeResume');await visible('recoverLocal');await click('recoverLocal')
    await contains('transferScope',/密钥 [A-F0-9]{12}/)
    await layout('transferDialog')
    if(out!==dir)await el('transferDialog').screenshot({path:join(out,'reset-password.png')})
    assert.equal(await el('transferKeyMode').inputValue(),'keep')
    await reject({name:'damaged.ngkey',mimeType:'application/octet-stream',buffer:readFileSync(key).subarray(0,900)},second)
    await page.evaluate(()=>{
      const put=IDBObjectStore.prototype.put
      IDBObjectStore.prototype.put=function(...args){
        if(this.name==='projects'){
          IDBObjectStore.prototype.put=put
          throw new DOMException('test','QuotaExceededError')
        }
        return put.apply(this,args)
      }
    })
    assert.match(await reject(key,second),/空间不足/)
    assert.deepEqual(await encryptedRows(),head)
    await reset(key,second);await click('transferGo');await hidden('transferDialog');await visible('safeRevision')
    assert.ok(await el('safeRevision option').count()>=4)
    assert.match(await text('safeRevision'),/双鱼原版/)
    await resume()
    const updated=await encryptedRows()
    assert.equal(updated.id,head.id);assert.notEqual(updated.rev,head.rev)
    assert.deepEqual(updated.box.slice(0,422),head.box.slice(0,422))
    assert.notDeepEqual(updated.box.slice(422),head.box.slice(422))
    assert.ok(modified.equals(await download('export','local.mp4')))
    await click('safeLock');await unlock(second,first)
    await click('projectSave');await visible('fileKeyMode')
    assert.equal(await el('fileKeyMode').inputValue(),'keep')
    await click('projectCancel')
    await history();await choose('保存修正');await choose('双鱼原版');await click('vClose')
    console.log('PASS local key reset after crash, damaged key, atomic quota abort, old password rejected, exact MP4')
    await ctx.close()
    await launch('portable-recovery',process.argv.includes('--firefox')?require('playwright').firefox:chromium)
    await pick(file);await click('recoverFile')
    await generate('transferKey',replacement)
    assert.match(await reject(replacement,third),/密钥/)
    await reset(key,third);await save('transferGo',copy);await hidden('transferDialog')
    assert.ok(bytes.equals(readFileSync(file)))
    await pick(copy);await click('recoverFile')
    assert.match(await reject(key,third),/密钥/)
    await click('transferCancel')
    await pick(copy);await el('projectPassword').fill(first);await click('projectAction')
    await contains('projectStatus',/密码错误/)
    assert.equal(await el('inheritKey').isChecked(),false)
    await el('inheritKey').check()
    await el('projectPassword').fill(third);await click('projectAction');await visible('safeOption')
    assert.equal(await el('packContents .packItem').count(),2)
    await click('projectAction');await done();await visible('safeLock')
    await click('safeLock');await click('safeResume');await click('recoverLocal')
    await reset(replacement,second);await click('transferGo');await visible('safeRevision')
    assert.ok(await el('safeRevision option').count()>=3)
    await resume();await history();await choose('保存修正');await choose('双鱼原版');await click('vClose')
    console.log('PASS portable reset, wrong key, replacement, unchanged source, both revisions, inherited key')
    await ctx.close();await launch('file-check')
    await pick(copy);await el('projectPassword').fill(third);await click('projectAction');await visible('safeOption')
    await click('projectAction');await done();await visible('safeLock');await visible('editClip')
    assert.equal((await encryptedRows()).box,undefined) // Shared file, no consent to inherit.
    assert.ok(original.equals(await download('export','file.mp4')))
    await audit('file',()=>unlock(third))
    await ctx.close();await launch();await unlock(second)
    await audit('local',()=>unlock(second))
    // Local-only enrollment, removing a key, and upgrading an old v3 archive.
    await ctx.close();await launch('new-project')
    await click('quickSafe');await visible('localKeyMode')
    await layout('safeDialog');await generate('localKey',key)
    await el('safePassword').fill(first);await el('safeAgain').fill(first);await click('safeAccept')
    await visible('safeLock');await click('safeLock');await click('safeResume');await click('recoverLocal')
    await reset(key,second);await el('transferKeyMode').selectOption('none')
    await click('transferGo');await visible('safeRevision')
    assert.equal((await encryptedRows()).box,undefined)
    await click('safeCancel');await click('safeResume');await enabled('safeAccept')
    assert.equal(await el('recoverLocal').isVisible(),false)
    await click('safeCancel')
    await pick(join(__dirname,'crossing-locked.nglyph'))
    assert.equal(await el('recoverFile').isVisible(),false)
    await click('rotateFile');await generate('transferKey',replacement)
    await el('oldSecret').fill('NoiseGlyph-Demo')
    await el('nextSecret').fill(second);await el('repeatSecret').fill(second)
    await save('transferGo',copy);await hidden('transferDialog')
    await pick(copy);await click('recoverFile');await reset(replacement,third)
    await save('transferGo',file);await hidden('transferDialog')
    await pick(file);await el('projectPassword').fill(third);await click('projectAction');await visible('safeOption')
    assert.equal(await el('packContents .packItem').count(),2)
    console.log('PASS local-only enrollment, key removal, v3 upgrade and v4 reset')
    await ctx.close();await launch('migration-with-key')
    await pick(join(__dirname,'crossing-history.nglyph'));await click('projectAction');await done();await state()
    await history();await click('migratePlain');await enabled('transferGo')
    await generate('transferKey',key)
    await el('nextSecret').fill(first);await el('repeatSecret').fill(first)
    await click('transferGo');await hidden('transferDialog');await visible('safeLock')
    await click('safeLock');await click('safeResume');await click('recoverLocal')
    await reset(key,second);await click('transferGo');await visible('safeRevision')
    assert.match(await text('safeRevision'),/双鱼原版/)
    await resume();await history();await choose('保存修正');await click('vClose')
    console.log('PASS migration with a recovery key, history intact after reset')
    assert.equal(workers,0);assert.deepEqual(errors,[]);assert.deepEqual(requests,[])
    console.log('PASS offline, no worker, no network, byte-identical portable and local MP4s')
  }
  async function testMigration(){
    const secret=()=>require('node:crypto').randomUUID()
    const first=secret(),second='新的密钥 '+secret(),note='私有底稿',mark='切换前的双鱼'
    const contains=(id,t)=>el(id).filter({hasText:t}).waitFor({state:'visible'})
    const hidden=id=>el(id).waitFor({state:'hidden'})
    async function summary(name='history'){
      return page.evaluate(async({name,note,mark,first,second})=>{
        const result=req=>new Promise((ok,no)=>{
          req.onsuccess=()=>ok(req.result);req.onerror=()=>no(req.error)
        })
        const db=await result(indexedDB.open('NoiseGlyph.'+name+'.v1:'+location.pathname))
        const read=(store,key=false)=>{
          const s=db.transaction(store).objectStore(store)
          return result(key?s.getAllKeys():s.getAll())
        }
        const rows=name==='history'?await read('versions'):[],plain=name==='history'?await read('media'):[]
        const heads=await read('projects'),keys=await read('objects',true),blocks=await read('objects')
        db.close()
        const digest=async blob=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer()))).join('.')
        const stored=[JSON.stringify([heads,keys,localStorage,sessionStorage])]
        for(const b of [...blocks,...heads.map(h=>h.index)]){
          if(!(b instanceof Blob)||b instanceof File)throw Error('Unexpected object or unfinished transfer')
          stored.push(await b.text())
        }
        const clean=stored.every(s=>![first,second,note,mark,'crossing.mp4','双鱼原版','"options"'].some(t=>s.includes(t)))
        return {clean,ids:rows.map(r=>r.id),plain:await Promise.all([...plain,...rows.map(r=>r.payload)].map(digest)),
          media:plain.length,projects:heads.length,keys,salt:heads.map(h=>[...h.salt]),revs:heads.map(h=>h.rev)}
      },{name,note,mark,first,second})
    }
    async function fill(password,old=''){
      await enabled('transferGo')
      if(old)await el('oldSecret').fill(old)
      await el('nextSecret').fill(password);await el('repeatSecret').fill(password)
      await click('transferGo')
    }
    async function modal(name){
      await enabled('transferGo')
      for(const width of [320,390,768]){
        await page.setViewportSize({width,height:760})
        assert.ok(await el('transferDialog').evaluate(e=>e.scrollWidth<=e.clientWidth+1))
      }
      await page.setViewportSize({width:1440,height:980})
      if(out!==dir)await el('transferDialog').screenshot({path:join(out,name+'.png')})
    }
    async function fault(mode){
      // In this test profile only, interrupt the draft read-back or fail
      // the last write after the old rows have already been queued for removal.
      await page.evaluate(mode=>{
        const proto=IDBObjectStore.prototype,put=proto.put
        proto.put=function(...args){
          if(this.name==='objects'&&args[1]==='~transfer'&&mode==='damage'){
            const [token,data]=args[0].writes.at(-1)
            args[0]={...args[0],writes:[...args[0].writes.slice(0,-1),[token,data.slice(0,-1)]]}
            proto.put=put
          }
          if(this.name==='projects'&&mode==='quota'){
            proto.put=put
            throw new DOMException('simulated','QuotaExceededError')
          }
          return put.apply(this,args)
        }
        if(mode==='crash'||mode==='cancel'){
          const subtle=SubtleCrypto.prototype,decrypt=subtle.decrypt
          subtle.decrypt=function(...args){
            if(document.getElementById('transferProgress').value>0){
              if(mode==='cancel'){
                subtle.decrypt=decrypt
                document.getElementById('transferCancel').click()
                return decrypt.apply(this,args)
              }
              document.body.dataset.readback='paused'
              return new Promise(()=>{})
            }
            return decrypt.apply(this,args)
          }
        }
      },mode)
    }
    async function unlock(password,wrong=null,expected=0){
      await visible('safeResume');await click('safeResume');await enabled('safeAccept')
      if(wrong){
        await el('safePassword').fill(wrong);await click('safeAccept')
        await contains('safeStatus','密码错误')
        assert.equal(await el('safeRevision option').count(),0)
      }
      await el('safePassword').fill(password);await click('safeAccept');await visible('safeRevision')
      if(expected)assert.equal(await el('safeRevision option').count(),expected)
      await click('safeAccept');await hidden('safeDialog');await visible('safeLock')
    }
    await launch()
    // Change the portable copy without restoring anything or importing rows.
    const fileSecret=secret(),portable=join(dir,'changed.nglyph')
    await el('projectFile').setInputFiles(join(__dirname,'crossing-locked.nglyph'))
    await visible('projectPassword');await click('rotateFile')
    await fill(fileSecret,secret());await contains('transferStatus','密码错误')
    const [copy]=await Promise.all([page.waitForEvent('download'),fill(fileSecret,'NoiseGlyph-Demo')])
    await copy.saveAs(portable);await hidden('transferDialog')
    assert.equal(readFileSync(portable).length,readFileSync(join(__dirname,'crossing-locked.nglyph')).length)
    assert.deepEqual((await summary()).plain,[])
    assert.equal((await summary('locked')).projects,0)
    await el('projectFile').setInputFiles(portable);await visible('projectPassword')
    await el('projectPassword').fill('NoiseGlyph-Demo');await click('projectAction');await contains('projectStatus','密码错误')
    await el('projectPassword').fill(fileSecret);await click('projectAction');await visible('safeOption')
    assert.equal(await el('packContents .packItem').count(),2)
    await click('projectCancel')
    console.log('PASS portable password change, complete history and no local import')
    await click('kindBar [data-kind="text"]');await el('words').fill(note);await click('shuffle')
    await history();await el('vTitle').fill(note);await click('vKeep');await enabled('vClose');await click('vClose')
    const sample=join(dir,'original-history.nglyph')
    copyFileSync(join(__dirname,'crossing-history.nglyph'),sample)
    await el('projectFile').setInputFiles(sample);await enabled('projectAction');await click('projectAction')
    await hidden('projectDialog');await state();rmSync(sample)
    const original=await download('export','original.mp4')
    await history();await el('vTitle').fill(mark);await click('vKeep');await enabled('vClose');await click('vClose')
    await click('down');await el('size').press('End');await click('swatches [data-style="classic"]')
    await state()
    const before=await download('export','before.mp4')
    assert.ok(!before.equals(original))
    await history()
    const old=await summary()
    assert.ok(old.ids.length>=7);assert.equal(old.media,1);assert.equal(old.projects,0)
    const names=await el('vList button').allTextContents()
    await click('migratePlain');await modal('migrate')
    await click('transferCancel');assert.deepEqual(await summary(),old)
    await click('migratePlain');await fault('cancel');await fill(first);await hidden('transferDialog')
    assert.deepEqual(await summary(),old)
    await click('migratePlain');await fault('crash');await fill(first)
    await page.locator('body[data-readback=paused]').waitFor({state:'attached'})
    await interrupt('recoverNow')
    await page.waitForFunction(async()=>{
      const db=await new Promise(r=>{
        const req=indexedDB.open('NoiseGlyph.history.v1:'+location.pathname);req.onsuccess=()=>r(req.result)
      })
      const n=await new Promise(r=>{
        const req=db.transaction('objects').objectStore('objects').count();req.onsuccess=()=>r(req.result)
      })
      db.close();return n===0
    })
    assert.deepEqual(await summary(),old)
    console.log('PASS interrupted readback, original history and media intact, draft reclaimed')
    await history();await click('migratePlain')
    for(const mode of ['damage','quota']){
      await fault(mode);await fill(first)
      await visible('transferStatus[data-error=true]')
      if(mode==='quota')assert.match(await text('transferStatus'),/空间不足/)
      assert.deepEqual(await summary(),old)
    }
    const main=page
    page=await ctx.newPage();observe()
    await page.goto(pathToFileURL(join(__dirname,'index.html')).href);await visible('recoverNow')
    const stale=page;page=main
    // A second writer changes the revision, even if the visible rows
    // subsequently return to exactly the same set.
    page=stale
    await history();await el('vTitle').fill('另一个标签页');await click('vKeep')
    await enabled('vClose');await choose('另一个标签页')
    await click('vDelete');await click('vYes');await enabled('vClose');await click('vClose')
    page=main
    await fill(first);await contains('transferStatus','普通历史已变化')
    assert.deepEqual(await summary(),old)
    await click('transferCancel');await click('vClose');await history();await click('migratePlain')
    console.log('PASS cancellation and concurrent update despite identical final source IDs')
    await fill(first);await hidden('transferDialog');await visible('safeLock')
    const migrated=await summary()
    assert.ok(migrated.clean);assert.equal(migrated.plain.length,0)
    assert.equal(migrated.projects,1);assert.equal(migrated.keys.length,old.ids.length+old.media)
    page=stale
    await click('vOpen');await contains('vNotice','已加密迁移');await stale.close();page=main
    await visible('editClip');await history()
    assert.deepEqual(await el('vList button').allTextContents(),names)
    await click('vClose')
    console.log('PASS damage, final transaction rollback, stale tab, metadata and cleanup',old.ids.length,'versions',old.media,'source')
    await interrupt('safeResume');await unlock(first,null,old.ids.length)
    assert.ok(before.equals(await download('export','migrated.mp4')))
    await audit('migrated',()=>unlock(first))
    await click('changeSecret');await modal('rotate')
    await fill(first,first);await contains('transferStatus','相同')
    await fill(second,secret());await contains('transferStatus','密码错误')
    await fault('quota');await fill(second,first);await contains('transferStatus','空间不足')
    assert.deepEqual(await summary(),migrated)
    await click('transferCancel');await click('safeLock');await unlock(first)
    await click('changeSecret');await fill(second,first);await hidden('transferDialog')
    const changed=await summary()
    assert.ok(changed.clean);assert.deepEqual(changed.plain,[])
    assert.notDeepEqual(changed.salt,migrated.salt)
    assert.equal(changed.keys.length,migrated.keys.length)
    assert.ok(changed.keys.every(k=>!migrated.keys.includes(k)))
    await interrupt('safeResume');await unlock(second,first,old.ids.length)
    assert.ok(before.equals(await download('export','rotated.mp4')))
    await audit('rotated',()=>unlock(second))
    await history();await choose(note);await choose(mark);await click('vDiff')
    assert.match(await text('vPixels'),/[1-9]\d* 格/)
    await restore()
    assert.ok(original.equals(await download('export','rollback.mp4')))
    await audit('rollback',()=>unlock(second))
    await history();await choose('回退前');await restore()
    assert.ok(before.equals(await download('export','undo.mp4')))
    await click('shuffle');await state()
    assert.deepEqual((await summary()).plain,[])
    console.log('PASS password change, failed change rollback, old password rejected, history, undo and encrypted autosave')
    if(process.argv.includes('--firefox')){
      await ctx.close();await launch('firefox',require('playwright').firefox)
      await el('projectFile').setInputFiles(join(__dirname,'crossing-locked.nglyph'))
      await visible('projectPassword');await el('projectPassword').fill('NoiseGlyph-Demo')
      await click('projectAction');await visible('safeOption');await click('projectAction')
      await visible('safeLock');await click('changeSecret');await fill(second,'NoiseGlyph-Demo')
      await hidden('transferDialog');await ctx.close();await launch('firefox',require('playwright').firefox)
      await unlock(second,'NoiseGlyph-Demo',3)
      assert.ok(original.equals(await download('export','firefox.mp4')))
      console.log('PASS Firefox password change for an existing encrypted project and restart')
    }
    assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);assert.equal(workers,0)
  }
  async function testVault(){
    const demo='NoiseGlyph-Demo',pin='不应明文保存的版本',file=join(dir,'fish-locked.nglyph')
    const source=readFileSync(join(__dirname,'crossing.mp4'))
    copyFileSync(join(__dirname,'crossing-locked.nglyph'),file)
    const statusContains=(id,t)=>page.waitForFunction(([i,v])=>document.getElementById(i).textContent.includes(v),[id,t])
    const waitSaved=async()=>{await state();await statusContains('vState','已加密保存')}
    async function modal(name){
      for(const width of [320,390,768]){
        await page.setViewportSize({width,height:820})
        assert.ok(await el('safeDialog').evaluate(e=>e.scrollWidth<=e.clientWidth+1))
      }
      await page.setViewportSize({width:1440,height:980})
      if(out!==dir)await el('safeDialog').screenshot({path:join(out,name+'.png')})
    }
    async function unlock(secret,check=false){
      await visible('safeResume');await click('safeResume');await enabled('safeAccept')
      if(check){
        assert.doesNotMatch(await text('safeDialog'),/双鱼|crossing|不应明文/)
        await modal('locked')
        await el('safePassword').fill(require('node:crypto').randomUUID());await click('safeAccept')
        await statusContains('safeStatus','密码错误')
        assert.equal(await el('safeRevision option').count(),0)
        assert.equal(await el('safePassword').inputValue(),'')
      }
      await el('safePassword').fill(secret);await click('safeAccept');await visible('safeRevision')
      assert.equal(await el('safePassword').inputValue(),'')
      if(check){
        assert.match(await text('safeRevision'),/不应明文保存的版本/)
        await modal('unlocked')
      }
      await click('safeAccept');await el('safeDialog').waitFor({state:'hidden'})
      await visible('safeLock')
    }
    async function inspect(){
      // Read only the temporary test profile. Verify the *stored* records,
      // including the encrypted index, without using the app's decoder.
      const output=await page.evaluate(async({pin,demo,signature,mediaSize})=>{
        const request=req=>new Promise((resolve,reject)=>{
          req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)
        })
        const visit=async name=>request(indexedDB.open('NoiseGlyph.'+name+'.v1:'+location.pathname))
        const plain=await visit('history')
        const entries=await Promise.all(['versions','media'].map(name=>request(plain.transaction(name).objectStore(name).count())))
        plain.close()
        const db=await visit('locked')
        const read=(store,keys=false)=>{
          const target=db.transaction(store).objectStore(store)
          return request(keys?target.getAllKeys():target.getAll())
        }
        const heads=await read('projects'),blocks=await read('objects'),keys=await read('objects',true)
        db.close()
        const strings=[pin,demo,'双鱼','crossing.mp4','打开工程','NGLY\x01','"options"']
        const decoder=new TextDecoder()
        let clean=true,media=0
        const check=text=>{if(strings.some(s=>text.includes(s)))clean=false}
        check(JSON.stringify([heads,keys,localStorage,sessionStorage]))
        for(const row of heads){
          if(Object.keys(row).sort().join(',')!=='id,index,rev,salt,saved'||row.salt.byteLength!==16)clean=false
        }
        for(const blob of [...blocks,...heads.map(h=>h.index)]){
          if(!(blob instanceof Blob)||blob instanceof File){clean=false;continue}
          if(blob.size===mediaSize+28)media++
          const b=new Uint8Array(await blob.arrayBuffer())
          check(decoder.decode(b))
          if(b.some((x,i)=>x===signature[0]&&signature.every((c,j)=>b[i+j]===c)))clean=false
        }
        return {clean,entries,projects:heads.length,objects:blocks.length,media}
      },{pin,demo,signature:[...source.subarray(0,80)],mediaSize:source.length})
      assert.equal(output.clean,true);assert.deepEqual(output.entries,[0,0])
      return output
    }
    await launch()
    for(const width of [320,390,768,1440]){
      await page.setViewportSize({width,height:980})
      assert.ok(await page.locator('.projectBar').evaluate(e=>e.scrollWidth<=e.clientWidth+1))
    }
    await click('quickSafe');await visible('safeAgain');await click('safeCancel')
    await el('projectFile').setInputFiles(file)
    await visible('projectPassword')
    await el('projectPassword').fill(demo);await click('projectAction')
    await visible('safeOption');assert.ok(await el('localLock').isChecked())
    await click('projectAction');await waitSaved()
    rmSync(file)
    const before=await download('export','before.mp4')
    await history();await el('vTitle').fill(pin);await click('vKeep');await enabled('vClose');await click('vClose')
    await click('down');await el('size').press('End');await click('swatches [data-style="classic"]')
    await waitSaved()
    const last=await download('export','before-crash.mp4')
    assert.ok(!before.equals(last))
    const initial=await inspect()
    assert.equal(initial.projects,1)
    assert.equal(initial.media,1)
    assert.ok(initial.objects>=6)
    console.log('Encrypted store before crash',initial)
    await interrupt('safeResume')
    assert.equal(await el('editClip').isVisible(),false)
    await unlock(demo,true)
    await visible('editClip')
    assert.equal(await el('size').inputValue(),'105')
    assert.ok(last.equals(await download('export','recovered.mp4')))
    await audit('recovered',()=>unlock(demo))
    await history();await choose(pin);await click('vDiff');await el('vSeek').press('End')
    assert.match(await text('vPixels'),/[1-9]\d* 格/)
    await shot('history')
    await restore()
    assert.ok(before.equals(await download('export','rolled-back.mp4')))
    await audit('rolled-back',()=>unlock(demo))
    await history();await choose('回退前');await restore()
    assert.ok(last.equals(await download('export','undo.mp4')))
    await click('editClip');await enabled('fixOpen');await click('fixOpen')
    await enabled('fixRemove');await click('fixRemove');await waitSaved()
    await interrupt('safeResume');await unlock(demo)
    await click('editClip');await enabled('fixOpen');await click('fixOpen')
    assert.ok(await el('fixRemove').isDisabled())
    await click('fixCancel');await click('clipCancel');await state()
    assert.equal((await inspect()).media,1)
    console.log('PASS original removed, two crashes, password retry, bytes, history, rollback, undo and brush draft')
    await history();await choose(pin)
    const baseline=await inspect()
    await page.evaluate(()=>{
      const put=IDBObjectStore.prototype.put
      IDBObjectStore.prototype.put=function(...args){
        if(this.name==='projects'){
          IDBObjectStore.prototype.put=put
          throw new DOMException('test','QuotaExceededError')
        }
        return put.apply(this,args)
      }
    })
    await click('vKeep');await enabled('vClose')
    assert.match(await text('vNotice'),/空间不足/)
    assert.deepEqual(await inspect(),baseline)
    await click('vClose');await click('safeLock')
    await visible('safeResume');await unlock(demo)
    await history();await choose(pin);await click('vClose')
    console.log('PASS atomic quota abort, lock, recovery and named retention')
    const main=page
    page=await ctx.newPage();observe()
    await page.goto(pathToFileURL(join(__dirname,'index.html')).href);await unlock(demo)
    const stale=page;page=main
    await click('shuffle');await waitSaved()
    page=stale
    await click('shuffle');await visible('vState[data-state=error]')
    assert.match(await el('vState').getAttribute('title'),/另一页/)
    await stale.close();page=main
    await click('safeLock');await visible('safeResume')
    await click('quickSafe');await visible('safeAgain');await click('safeCancel')
    await click('safeResume');await enabled('safeRemove');await click('safeRemove')
    await click('vNo');await enabled('safeRemove')
    await click('safeRemove');await click('vYes');await el('safeDialog').waitFor({state:'hidden'})
    assert.equal((await inspect()).objects,0)
    console.log('PASS stale writer rejected and local-only encrypted history deleted')
    // Start encrypted editing *before* typing private text. No file export.
    await ctx.close()
    const engine=process.argv.includes('--firefox')?require('playwright').firefox:chromium
    const password=require('node:crypto').randomUUID()
    await launch('new-project',engine)
    await click('vOpen');await enabled('startSafe');await click('startSafe');await visible('safeAgain')
    await el('safePassword').fill(password);await el('safeAgain').fill(password);await click('safeAccept')
    await waitSaved();await page.locator('button[data-kind=text]').click()
    await el('words').fill(pin);await click('shuffle')
    await waitSaved()
    assert.ok((await inspect()).objects>=2)
    await ctx.close();await launch('new-project',engine)
    await visible('safeResume')
    assert.notEqual(await el('words').inputValue(),pin)
    await unlock(password)
    assert.equal(await el('words').inputValue(),pin)
    await inspect()
    console.log('PASS encrypted from first edit and private text restored after restart in',engine.name())
    assert.equal(workers,0);assert.deepEqual(requests,[]);assert.deepEqual(errors,[])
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
    // This suite explicitly exercises the opt-out, tab-only mode.
    async function unlock(file,secret){
      await pick(file);await visible('projectPassword')
      assert.equal(await text('projectInfo').then(s=>s.includes('双鱼')),false)
      assert.equal(await el('packContents .packItem').count(),0)
      await el('projectPassword').fill(secret);await click('projectAction')
      await page.waitForFunction(()=>document.querySelector('#projectHeading').textContent.includes('已解锁'))
      assert.equal(await el('projectPassword').inputValue(),'')
      assert.equal(await el('projectConfirm').inputValue(),'')
      await el('localLock').uncheck()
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
          const req=indexedDB.open('NoiseGlyph.history.v1:'+location.pathname)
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
    assert.ok(await el('localLock').isChecked())
    const existing=await storage()
    const bytes=await saveLocked(archive,password)
    await visible('safeLock')
    await click('shuffle');await state()
    assert.deepEqual(await storage(),existing)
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
    if(process.argv.includes('--recovery'))return await testRecovery()
    if(process.argv.includes('--migrate'))return await testMigration()
    if(process.argv.includes('--vault'))return await testVault()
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
      for(const k of ['vState','vNotice','vInfoA','vInfoB','recoverText','clipMessage','projectStatus','packTip','safeStatus','safeSummary']){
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

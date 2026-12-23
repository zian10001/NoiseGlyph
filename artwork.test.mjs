// Run in the checkout with Node.js 20+ and FFmpeg with libx264 on PATH.
import assert from 'node:assert/strict'
import {readFileSync, mkdtempSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'

const html=readFileSync(new URL('./index.html',import.meta.url),'utf8')
const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1])
assert.equal(ids.length,new Set(ids).size,'Duplicate HTML id')
const js=html.split('<script>')[1].split('</script>')[0]
const lib=js.slice(0,js.indexOf('const byId=')).trim()+
  '\n'+js.slice(js.indexOf('// Non-fragmented ISO'),js.indexOf('// Keep decoding,'))
const api='gifClock,clipSize,clipTimes,sourceIndices,prepareClip,cutClipFrame,composeClip,sequenceDice,gallop,readShape,buildArtwork,noiseCodec,raster,encodeMovie,readMovie,binaryMask,inspectMotion,measureTarget,strideBaseline,quickBaseline,similarity'
const {gifClock,clipSize,clipTimes,sourceIndices,prepareClip,cutClipFrame,composeClip,sequenceDice,gallop,readShape,buildArtwork,noiseCodec,raster,encodeMovie,readMovie,binaryMask,inspectMotion,measureTarget,strideBaseline,quickBaseline,similarity}=
  new Function('return '+lib+';return {'+api+'}})()')()
const signal=new AbortController().signal
const probe=noiseCodec()
const ff=(args,input)=>execFileSync('ffmpeg',['-v','error','-y',...args],{input,maxBuffer:4e7})
const measure=(target,reference=null)=>measureTarget(target,reference,null,false,signal,()=>{})

function readClip(bytes){
  const movie=readMovie(new Uint8Array(bytes).buffer)
  assert.deepEqual([movie.width,movie.height,movie.fps,movie.count,movie.duration],[1280,720,30,240,8])
  const y=ff(['-i','pipe:0','-vf','scale=320:180:flags=area:out_range=full,format=gray','-f','rawvideo','pipe:1'],bytes)
  assert.equal(y.length,240*57600)
  const frames=Array.from({length:240},(_,j)=>y.subarray(j*57600,(j+1)*57600))
  const motion=inspectMotion(frames)
  assert.ok(motion.good,'Unable to recover foreground')
  const baseline=motion.poses?strideBaseline(frames,motion):quickBaseline(frames,motion.mask,motion)
  return {movie,frames,motion,baseline}
}
function compress(bytes,tmp){
  const dest=join(tmp,'received.mp4')
  ff(['-i','pipe:0','-an','-c:v','libx264','-threads','1','-r','30','-g','60',
    '-b:v','1500k','-minrate','1500k','-maxrate','1500k','-bufsize','1500k',
    '-x264-params','nal-hrd=cbr:sync-lookahead=0','-movflags','+faststart',dest],bytes)
  return readClip(readFileSync(dest))
}
function mark(mode){
  // One ring with a transparent hole, then both polarities of the same opaque mark.
  const pixels=new Uint8Array(128*96*4)
  for(let y=0;y<96;y++)for(let x=0;x<128;x++){
    const d=Math.hypot(x-64,y-48), ink=d>20&&d<42
    const c=(mode==='light'?ink:!ink)?255:0
    pixels.set([c,c,c,mode==='alpha'&&!ink?0:255],4*(y*128+x))
  }
  const result=readShape(pixels,128,96,'auto',128)
  assert.equal(result.mode,mode)
  assert.equal(result.mask[90*320+160],0)
  assert.equal(result.mask[90*320+212],1)
  const edge=readShape(pixels,128,96,'edge',80).mask
  assert.ok(edge.some(Boolean)&&!edge[90*320+212])
  return result.mask
}
function checkRecovered(s,t){
  assert.ok(Math.abs(t.movie.mbps-1.5)<.09)
  const m=t.motion
  if(s.poses){
    assert.deepEqual([m.period,m.flip,m.scale,m.bg,m.fg],[s.period,s.flip,s.scale,s.bg,s.fg])
    assert.ok(m.sim>.89,'Insufficient measured phase overlap')
    for(let i=0;i<s.period;i++)assert.deepEqual(m.poses[i],binaryMask(s,i))
  }else{
    assert.ok(!m.poses,'A static image was classified as a gallop')
    assert.ok(similarity(m.mask,binaryMask(s))>.94)
  }
}

async function checkFaults(s,t){
  // A single exposed pose should be reported at precisely the inserted frame.
  const frames=t.frames.slice(), index=96, binary=binaryMask(s,index)
  frames[index]=frames[index].map((p,i)=>binary[i]?255:p)
  const faulty=await measure({...t,frames,motion:inspectMotion(frames)})
  assert.deepEqual(faulty.suspect,[index])
  const still=Array.from({length:240},(_,i)=>raster({...s,poses:null},i).map(x=>255*x))
  assert.ok(!inspectMotion(still).poses,'A frozen horse silhouette was classified as a gallop')
  const wrong={...t,motion:{...t.motion,flip:!t.motion.flip}}
  assert.ok((await measure(t,wrong)).pick.uncertain)
  console.log('PASS · exposed pose #097, frozen silhouette and mismatched original')
}
async function run(tmp,options,size=100,dir=1){
  const opt={kind:'horse',style:'classic',period:20,flip:false,coarse:false,...options}
  const {scene:s,error}=buildArtwork(size,12345,dir,probe,opt)
  assert.ok(!error,error)
  const bytes=await encodeMovie(s,()=>{},()=>false)
  const raw=readClip(bytes)
  checkRecovered(s,raw)
  for(let k=0;k<240;k++){
    const ideal=raster(s,k)
    assert.ok(raw.frames[k].every((v,i)=>v===255*ideal[i]),'Cell mismatch at '+k)
  }
  const before=await measure(raw)
  assert.equal(before.suspect.length,0)
  if(s.poses)assert.ok(before.pick.ideal>0&&!before.pick.baseline)
  const t=compress(bytes,tmp)
  checkRecovered(s,t)
  const result=await measure(t,raw)
  assert.equal(result.pick.baseline,raw.baseline)
  assert.equal(result.rows.length,240)
  assert.equal(result.suspect.length,0)
  assert.ok(!result.pick.uncertain&&result.retention>90&&!result.sustained)
  console.log('PASS',s.kind,s.style,s.period||'static',s.flip?'left':'right',s.block*4+'px',
    t.movie.mbps.toFixed(3)+' Mbps',result.retention.toFixed(2)+'%', 'peak',result.rows[result.worst].risk.toFixed(2))
  if(s.poses&&s.period===20&&s.style==='classic')await checkFaults(s,t)
}

// Exercise the same timeline, masks and noise codec as the offline UI.
// FFmpeg provides independent RGBA frames in place of the browser decoders.
function fixture(file,playback='loop'){
  const bytes=readFileSync(new URL(file,import.meta.url)),gif=file.endsWith('.gif')
  const movie=gif?gifClock(bytes):readMovie(new Uint8Array(bytes).buffer,true)
  const starts=gif?movie.starts:movie.view.map(q=>q.pts)
  if(gif){
    assert.equal(starts.length,36)
    assert.deepEqual(starts.slice(0,4).map(v=>Math.round(100*v)),[0,4,11,16])
    assert.throws(()=>gifClock(bytes.subarray(0,110)))
  }else{
    assert.equal(movie.count,72)
    assert.throws(()=>readMovie(new Uint8Array(bytes).buffer),/横版/)
  }
  const {w,h}=clipSize(movie.w||movie.width,movie.h||movie.height)
  const pixels=ff(['-i','pipe:0','-vf','scale='+w+':'+h+':flags=area','-fps_mode','passthrough',
    '-f','rawvideo','-pix_fmt','rgba','pipe:1'],bytes)
  const stride=w*h*4
  assert.equal(pixels.length,stride*starts.length)
  const source=starts.map((_,k)=>pixels.subarray(k*stride,(k+1)*stride))
  const plan=clipTimes(0,movie.duration,playback)
  const frames=sourceIndices(starts,plan.times).map(i=>source[i])
  const src=prepareClip(frames,w,h)
  assert.equal(src.auto,gif?'alpha':'color')
  const planes=frames.map(f=>cutClipFrame(src,f,src.auto,gif?128:44,'tidy'))
  const clip=composeClip(planes,w,h,plan.order)
  assert.equal(clip.missing,0,clip.error)
  assert.equal(clip.masks.length,240)
  assert.ok(clip.masks.some(m=>similarity(m,clip.masks[0])<.75),'Lost subject motion')
  const blank=new Uint8Array(w*h),drop=planes.slice()
  drop[1]=blank
  assert.equal(composeClip(drop,w,h,plan.order).missing,1)
  drop[2]=drop[3]=blank
  assert.ok(composeClip(drop,w,h,plan.order).error)
  return clip
}
function checkTimeline(){
  const ids=clipTimes(1,1,'bounce')
  assert.deepEqual(ids.order.slice(28,32),[28,29,28,27])
  assert.equal(clipTimes(0,1,'loop').order[30],0)
  assert.equal(clipTimes(.5,2,'stretch').times.length,240)
  assert.deepEqual(sourceIndices([0,.05,.2],[0,.05,.17,.2,.23]),[0,1,1,2,2])
  // A moving square over a static, multicolored background.
  const frames=Array.from({length:15},(_,j)=>{
    const buf=new Uint8Array(80*60*4)
    for(let y=0;y<60;y++)for(let x=0;x<80;x++){
      const v=x>=4*j+2&&x<4*j+14&&y>=12&&y<32
      buf.set(v?[255,255,255,255]:[x*2,y*3,42,255],4*(y*80+x))
    }
    return buf
  })
  const src=prepareClip(frames,80,60)
  assert.equal(src.auto,'moving')
  for(const frame of frames){
    const m=cutClipFrame(src,frame,src.auto,32,'largest')
    assert.equal(m.reduce((a,b)=>a+b),236)
  }
}
async function checkAnimation(tmp,clip,style,dir=1,coarse=false){
  const {scene:s,error}=buildArtwork(100,12345,dir,probe,{kind:'clip',clip,style,coarse})
  assert.ok(!error,error)
  const bytes=await encodeMovie(s,()=>{},()=>false)
  const raw=readClip(bytes),received=compress(bytes,tmp)
  const masks=s.poses.map((_,k)=>binaryMask(s,k))
  const estimates=[]
  for(const t of [raw,received]){
    assert.ok(Math.abs(t.movie.mbps-1.5)<.09)
    assert.ok(t.motion.clip&&!t.motion.exact)
    assert.ok(sequenceDice(t.motion.fields,masks)>.88)
    const blind=await measure(t)
    assert.ok(blind.pick.uncertain)
    estimates.push(blind.suspect.length)
    assert.equal(blind.rows.length,240)
    if(t===raw){
      for(let k=0;k<240;k++){
        const expected=raster(s,k)
        assert.ok(t.frames[k].every((v,i)=>v===expected[i]*255))
      }
    }
    t.motion=inspectMotion(t.frames,[s])
    assert.ok(t.motion.exact&&t.motion.sim>.88)
    t.baseline=strideBaseline(t.frames,t.motion)
    assert.equal((await measure(t)).suspect.length,0)
  }
  const checked=await measure(received,raw)
  assert.ok(!checked.pick.uncertain&&checked.retention>90)
  if(style==='classic'){
    assert.throws(()=>inspectMotion(received.frames.slice(0,239)),/240/)
    const frames=received.frames.slice(),j=114
    frames[j]=frames[j].map((p,i)=>masks[j][i]?255:p)
    const leak=await measure({...received,frames,motion:inspectMotion(frames,[s])})
    assert.deepEqual(leak.suspect,[j])
  }
  console.log('PASS clip',style,'estimated flags',estimates.join('/'),s.block*4+'px',received.movie.mbps.toFixed(3)+' Mbps',
    checked.retention.toFixed(2)+'%', 'Dice',received.motion.sim.toFixed(3),'peak',checked.rows[checked.worst].risk.toFixed(2))
}
async function runClips(tmp){
  checkTimeline()
  const fish=fixture('./koi.gif'),rocket=fixture('./flight.mp4','bounce')
  await checkAnimation(tmp,fish,'classic')
  await checkAnimation(tmp,rocket,'counter',-1,true)
  if(process.argv.includes('--full')){
    await checkAnimation(tmp,fish,'sparse')
    await checkAnimation(tmp,rocket,'cross')
    await checkAnimation(tmp,fish,'lateral',-1)
    await checkAnimation(tmp,rocket,'pixel')
  }
}

const tmp=mkdtempSync(join(tmpdir(),'noiseglyph-art-'))
try{
  await runClips(tmp)
  if(!process.argv.includes('--clips-only')){
    for(const n of [16,20,24])for(let k=0;k<n;k++){
      const pose=gallop(k/n,1.05)
      assert.ok(pose.every((v,i)=>!v||i>=320&&i<57600-320&&i%320>0&&i%320<319),'Pose hits an edge')
    }
    const bitmap=mark('alpha')
    assert.deepEqual(bitmap,mark('dark'))
    assert.deepEqual(bitmap,mark('light'))
    assert.ok(buildArtwork(100,12345,1,probe,{kind:'paint',bitmap:new Uint8Array(57600),style:'classic'}).error)
    await run(tmp,{})
    await run(tmp,{kind:'image',bitmap,smooth:1})
    await run(tmp,{style:'counter',period:24,flip:true,coarse:true},93,-1)
    await run(tmp,{style:'lateral',period:16,flip:true},101,-1)
    await run(tmp,{style:'pixel'},105)
    await run(tmp,{style:'cross'})
    await run(tmp,{style:'sparse'})
  }
}finally{rmSync(tmp,{recursive:true,force:true})}

// Run in the checkout with Node.js 20+ and FFmpeg with libx264 on PATH.
import {createRequire} from 'node:module'
import {createHash,pbkdf2Sync,createDecipheriv} from 'node:crypto'
import {gunzipSync} from 'node:zlib'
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
const api='projectCodec,projectLock,reviewTimeline,paintStroke,correctTracks,editId,createPointTracker,bidirectionalJobs,occupiedPixels,mergeStep,subjectPlane,clipClean,gifClock,clipSize,clipTimes,sourceIndices,prepareClip,cutClipFrame,composeClip,sequenceDice,gallop,readShape,buildArtwork,noiseCodec,raster,encodeMovie,readMovie,binaryMask,inspectMotion,measureTarget,strideBaseline,quickBaseline,similarity'
const {projectCodec,projectLock,reviewTimeline,paintStroke,correctTracks,editId,createPointTracker,bidirectionalJobs,occupiedPixels,mergeStep,subjectPlane,clipClean,gifClock,clipSize,clipTimes,sourceIndices,prepareClip,cutClipFrame,composeClip,sequenceDice,gallop,readShape,buildArtwork,noiseCodec,raster,encodeMovie,readMovie,binaryMask,inspectMotion,measureTarget,strideBaseline,quickBaseline,similarity}=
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
    const frames=received.frames.slice(),j=masks[114].some(Boolean)?114:masks.findIndex(m=>m.some(Boolean))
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

// Decode the very same assets as the offline worker. No npm packages or
// external model files. Check hashes before executing the embedded driver.
async function offlineTracker(){
  function asset(id,sha){
    const encoded=html.split('<script id="'+id+'" type="application/octet-stream">')[1].split('</script>')[0]
    const file=gunzipSync(Buffer.from(encoded,'base64'))
    assert.equal(createHash('sha256').update(file).digest('hex'),sha)
    return file
  }
  const model=asset('aiModel','e24338a717c1b7ad8d159666677ef400babb7f33b8ad60c4d96db4ecf694cd25')
  const wasm=asset('aiWasm','40f49cc2d458ec09bb43db160e9e55f4b3c790a4c1d1fa280f8a61796296cf8e')
  const driver=asset('aiDriver','d5c71816525140d7a35b59a908d3b07d42741576630e647d246c19c6fa72d63d')
  const factory=new Function('require','__dirname','module','exports',driver+'\nreturn tflite_web_api_ModuleFactory')(
    createRequire(import.meta.url),'.',{exports:{}},{})
  return createPointTracker(factory,model,wasm,320,180)
}

async function aiScene(tmp){
  const track=await offlineTracker()
  function decode(file,scale){
    return ff(['-i','pipe:0',...scale,'-fps_mode','passthrough','-pix_fmt','rgba','-f','rawvideo','pipe:1'],
      readFileSync(new URL(file,import.meta.url)))
  }
  const pixels=decode('reef.mp4',['-vf','scale=320:180:flags=area'])
  const fish=decode('koi.gif',[])
  assert.equal(pixels.length,30*230400)
  assert.equal(fish.length,36*480*300*4)
  const frame=k=>pixels.subarray(k*230400,(k+1)*230400)
  // Recreate alpha at pixel centers from the original artwork, independently
  // of the compressed RGB, network, tracking, and noise detector.
  function iou(mask,k,upper){
    const t=k/29,src=upper?(k+10)%36:k
    const width=upper?212:Math.floor(232+55*Math.sin(Math.PI*t)),height=Math.round(width*5/8)
    const x0=upper?404-12*k:12+13*k,y0=upper?5:160-Math.round(13*Math.cos(2*Math.PI*t))
    let common=0,union=0
    for(let i=0;i<mask.length;i++){
      let x=Math.floor((2*(i%320)+1-x0)*480/width)
      const y=Math.floor((2*(i/320|0)+1-y0)*300/height)
      if(upper)x=479-x
      const gt=x>=0&&y>=0&&x<480&&y<300&&fish[4*((src*300+y)*480+x)+3]>=128
      const pred=!!mask[i]
      common+=gt&&pred;union+=gt||pred
    }
    return common/union
  }
  const plan=clipTimes(0,2,'loop'),ids=sourceIndices(Array.from({length:30},(_,k)=>k/15),plan.times)
  let clip
  for(const upper of [false,true]){
    const planes=[],scores=[]
    for(let i=0;i<30;i++){
      const r=track(frame(i),i?null:upper?{x:252,y:32}:{x:65,y:108})
      assert.ok(!r.review&&!r.invalid,'Lost target at '+i)
      const bits=clipClean(r.mask.map(v=>+(v>=128)),320,180,'tidy')
      scores.push(iou(bits,i,upper));planes.push(bits)
    }
    console.log('AI',upper?'upper':'lower','IoU mean',(scores.reduce((a,b)=>a+b)/30).toFixed(4),'minimum',Math.min(...scores).toFixed(4))
    assert.ok(Math.min(...scores)>.8)
    if(!upper)clip=composeClip(ids.map(i=>planes[i]),320,180,plan.order)
  }
  assert.ok(track(new Uint8Array(230400),null).review,'Missing dropout warning')
  const corrected=track(frame(0),{x:65,y:108})
  assert.ok(!corrected.review&&iou(corrected.mask.map(v=>+(v>=128)),0,false)>.8)
  assert.equal(clip.missing,0)
  await checkAnimation(tmp,clip,'classic')
}

// Optional public-data sanity check. Only the first click is given to the
// model. Labels are read separately to score predictions, never as prompts.
async function davisSample(root){
  assert.ok(root,'Pass the DAVIS 2017 trainval directory after --davis')
  const track=await offlineTracker()
  for(const [name,x,y,count] of [
    ['car-roundabout',163,102,75],['blackswan',123,118,50],
    ['dog',124,51,60],['dance-twirl',158,66,90]
  ]){
    const read=(type,pattern,filter,fmt)=>ff(['-i',join(root,type,'480p',name,pattern),
      '-vf','scale=320:180:flags='+filter,'-f','rawvideo','-pix_fmt',fmt,'pipe:1'])
    const pixels=read('JPEGImages','%05d.jpg','area','rgba')
    // These four sequences each have exactly one annotated foreground object.
    const labels=read('Annotations','%05d.png','neighbor','gray')
    assert.equal(labels.length,count*57600)
    assert.equal(pixels.length,count*230400)
    let review=0,constrained=0
    const scores=[]
    for(let k=0;k<count;k++){
      const r=track(pixels.subarray(k*230400,(k+1)*230400),k?null:{x,y})
      review+=+r.review;constrained+=+!!r.constrained
      const m=clipClean(r.mask.map(v=>+(v>=128)),320,180,'tidy')
      let common=0,union=0
      for(let i=0;i<m.length;i++){
        const target=labels[k*57600+i]>0
        common+=target&&m[i];union+=target||m[i]
      }
      scores.push(common/union)
    }
    const mean=scores.reduce((sum,x)=>sum+x,0)/count
    console.log(name,count,'IoU mean',mean.toFixed(4),'minimum',Math.min(...scores).toFixed(4),
      'review',review,'constrained',constrained)
    assert.ok(mean>.72,'Target tracking regression: '+name)
  }
}
// Use visible alpha as ground truth, independently of the predicted masks.
// A high union score alone would not detect swapped identities.
async function multiScene(tmp){
  const model=await offlineTracker()
  function rgba(name,filter=[]){
    return ff(['-i','pipe:0',...filter,'-fps_mode','passthrough','-pix_fmt','rgba','-f','rawvideo','pipe:1'],
      readFileSync(new URL(name,import.meta.url)))
  }
  const pixels=rgba('crossing.mp4',['-vf','scale=320:180:flags=area']),fish=rgba('koi.gif')
  assert.equal(pixels.length,36*230400)
  const frame=k=>pixels.subarray(230400*k,(k+1)*230400)
  const start=[{x:74,y:90},{x:255,y:84}]
  function truth(k,i){
    const width=i?144:272,height=width*5/8
    const x0=i?452-12*k:9+10*k,y0=i?128:95
    return new Uint8Array(57600).map((_,p)=>{
      let x=Math.floor((2*(p%320)+1-x0)*480/width)
      const y=Math.floor((2*(p/320|0)+1-y0)*300/height)
      if(i)x=479-x
      return +(x>=0&&x<480&&y>=0&&y<300&&fish[4*(((k+10*i)%36*300+y)*480+x)+3]>=128)
    })
  }
  const iou=(a,b)=>{
    let common=0,union=0
    for(let p=0;p<a.length;p++){common+=a[p]&b[p];union+=a[p]|b[p]}
    return union?common/union:1
  }
  const run=model.group(),scores=[],poses=[],perId=[],hidden=[],recovered=[]
  for(let k=0;k<36;k++){
    const r=run(frame(k),k?[null,null]:start)
    assert.equal(r.items.length,2)
    const [a,b]=r.items.map(item=>item.mask.map(v=>+(v>=128)))
    assert.ok(!a.some((v,p)=>v&&b[p]),'Double assignment at '+k)
    const big=truth(k,0),small=truth(k,1).map((v,p)=>v&!big[p])
    const expected=big.map((v,p)=>v|small[p])
    const merged=subjectPlane(r,320,180,128,'tidy')
    scores.push(iou(merged,expected));poses.push(merged)
    perId.push([iou(a,big),iou(b,small)])
    if(k<10||k>=26){
      assert.ok(Math.min(...perId[k])>.80,'Identity drift at '+k)
      assert.ok(iou(subjectPlane(r,320,180,128,'largest'),expected)>.8,'Smaller target removed')
    }
    if(r.items[1].hidden){hidden.push(k+1);assert.equal(b.some(Boolean),false)}
    if(r.items[1].recovered)recovered.push(k+1)
  }
  const mean=a=>a.reduce((s,v)=>s+v,0)/a.length
  console.log('Multi · hidden',hidden,'recovered',recovered,'union IoU',mean(scores).toFixed(4),
    'minimum',Math.min(...scores).toFixed(4),'last 10 by ID',
    [0,1].map(i=>mean(perId.slice(-10).map(s=>s[i])).toFixed(4)))
  assert.ok(hidden.includes(17)&&recovered.some(k=>k>17&&k<=27))
  assert.ok(mean(scores)>.88&&Math.min(...scores)>.70)
  const plan=clipTimes(0,2,'loop')
  const ids=sourceIndices(poses.map((_,i)=>i/18),plan.times)
  const clip=composeClip(ids.map(i=>poses[i]),320,180,plan.order)
  assert.equal(clip.missing,0,clip.error)
  await checkAnimation(tmp,clip,'classic')
  // Original non-intersecting reef. Reverse the click order, hide one fish
  // for three frames, then restore it without a new prompt.
  const reef=rgba('reef.mp4',['-vf','scale=320:180:flags=area'])
  const f=k=>new Uint8ClampedArray(reef.subarray(230400*k,230400*(k+1)))
  const prompts=[{x:252,y:32},{x:65,y:108}]
  assert.throws(()=>model.group()(f(0),[prompts[0],prompts[0]]),/重合/)
  const next=model.group()
  for(let k=0;k<30;k++){
    const image=f(k),covered=k>=5&&k<=7
    if(covered)for(let i=0;i<69*320;i++)image.set([21,86,121,255],4*i)
    const r=next(image,k?[null,null]:prompts)
    assert.ok(!r.items[1].hidden&&r.items[1].point.y>70,'Lower fish lost at '+k)
    if(covered)assert.ok(r.items[0].hidden,'Occluder misidentified at '+k)
    else assert.ok(!r.items[0].hidden&&r.items[0].point.y<70,'Upper fish lost at '+k)
    if(k===8)assert.ok(r.items[0].recovered)
  }
  console.log('PASS reef · independent trajectories, duplicate prompt, 3-frame occluder, automatic recovery')
  // Four transparent quadrants exercise the upper limit and point correction.
  const four=model.group(),seeds=[{x:70,y:45},{x:230,y:45},{x:70,y:135},{x:230,y:135}]
  function tiles(k){
    const data=new Uint8ClampedArray(230400)
    for(let i=0;i<57600;i++){
      const u=(i%160)*3,v=Math.floor(((i/320|0)%90)*300/90)
      const p=((k*300+v)*480+u)*4
      data.set(fish.subarray(p,p+4),i*4)
    }
    return data
  }
  for(let k=0;k<3;k++){
    const row=four(tiles(k),k===0?seeds:k===1?[null,seeds[1],null,null]:Array(4).fill(null))
    for(const [i,r] of row.items.entries()){
      assert.ok(!r.hidden&&Math.floor(r.point.x/160)===i%2)
      assert.equal(Math.floor(r.point.y/90),i>>1)
    }
  }
  const away=model.group()
  away(frame(0),start)
  for(let j=0;j<18;j++)assert.ok(away(new Uint8ClampedArray(230400),[null,null]).invalid)
  assert.ok(away(frame(0),[null,null]).items.every(a=>a.recovered&&!a.hidden))
  assert.ok(away(frame(0),start).items.every(a=>!a.hidden))
  console.log('PASS four IDs, manual correction, long absence, rediscovery and re-anchor')
}

// Known geometry and injected faults. The two identities keep exactly the
// same union during a swap, so a detector based only on area would miss it.
function correctionChecks(){
  const w=96,h=54,n=w*h,length=17
  const frames=[],records=[],times=[]
  const mask=(x,y,rx,ry)=>new Uint8Array(n).map((_,p)=>
    Math.abs(p%w-x)<=rx&&Math.abs((p/w|0)-y)<=ry?255:0)
  const center=k=>({x:17+k*3,y:18})
  for(let k=0;k<length;k++){
    const {x,y}=center(k),frame=new Uint8ClampedArray(n*4)
    const a=mask(x,y,10,8),b=mask(78-k*2,39,9,6)
    for(let p=0;p<n;p++)frame.set(a[p]?[219,44+((p%w-x+12)%4)*15,26,255]:
      b[p]?[37,192,112,255]:[8,29,53,255],p*4)
    const items=[{mask:a},{mask:b}]
    if(k===1||k===2)items[0]={mask:new Uint8Array(n),hidden:true}
    if(k===4||k===5)items.reverse()
    if(k===12)items[0]={mask:mask(x,y,5,4)}
    frames.push(frame);records.push({items});times.push(k/10)
  }
  const points=new Map([[0,[{x:17,y:18},{x:78,y:39}]]])
  const scan=reviewTimeline({frames,w,h},records,points,times,128,'keep')
  const spans=scan.review.spans
  for(const [kind,from,to] of [['lost',1,2],['swap',4,5],['shape',12,12]])
    assert.ok(spans.some(r=>r.kind===kind&&r.id===0&&r.from<=from&&r.to>=to),kind)
  const make=(k,sign,x,y,seconds=1)=>{
    const delta=new Int8Array(n)
    paintStroke(delta,w,h,{x,y},{x,y:y+1},2,sign)
    return [editId(0,k),{id:0,k,delta,seconds}]
  }
  const erased=make(9,-1,center(9).x,18)
  const missing=make(2,1,center(2).x,18)
  const redone=correctTracks(scan,new Map([erased,missing]))
  assert.equal(redone.layers[1][0][18*w+center(1).x],1,'Repair a missed observation from its neighbor')
  assert.equal(redone.layers[2][0][18*w+center(2).x],1)
  for(const k of [8,9,10]){
    const p=18*w+center(k).x
    assert.equal(redone.layers[k][0][p],0,'Erase should follow the subject')
    assert.equal(redone.planes[k][p],0)
    assert.equal(scan.base[k][0][p],1,'Immutable input')
  }
  assert.deepEqual(redone.layers[5],scan.base[5],'Stop at ambiguous identity')
  redone.layers.forEach((layer,k)=>assert.equal(layer[1],scan.base[k][1]))
  const stray=correctTracks(scan,new Map([make(9,1,17,15)]))
  assert.equal(stray.layers[9][0][15*w+17],1,'Explicit key is authoritative')
  assert.equal(stray.ranges.get('0@9').from,9,'Do not follow unrelated background')
  assert.equal(stray.ranges.get('0@9').to,9)
  const nearColor=frames.map(frame=>frame.slice())
  for(const f of nearColor)for(let p=0;p<n;p++)if((p/w|0)<25&&p%w<24)f.set([219,59,26,255],4*p)
  const colorScan=reviewTimeline({frames:nearColor,w,h},records,points,times,128,'keep')
  const island=correctTracks(colorScan,new Map([make(9,1,12,15)]))
  assert.equal(island.ranges.get('0@9').to,9,'Detached patch with identical color')
  const clipped=correctTracks(scan,new Map([make(9,-1,44,18,0)]))
  assert.deepEqual(clipped.ranges.get('0@9'),{from:9,to:9})
  const again=correctTracks(scan,new Map([erased,make(10,1,47,18)]))
  assert.equal(again.layers[10][0][18*w+47],1,'Later key is protected')
  assert.equal(again.layers[9][0][18*w+44],0,'Earlier key is protected')
  const stopped=correctTracks(reviewTimeline({frames,w,h},records,
    new Map([...points,[10,[center(10),null]]]),times,128,'keep'),new Map([erased]))
  assert.equal(stopped.layers[10][0][18*w+47],1,'Click is a boundary')
  const bounds=new Int8Array(n)
  paintStroke(bounds,w,h,{x:0,y:0},{x:0,y:6},3,1)
  assert.equal(bounds[w-1],0,'No row wrap')
  assert.equal(bounds[3*w],1)
  const merged=records.map((r,k)=>k!==8?r:{items:[{...r.items[0],merged:true},r.items[1]]})
  const block=correctTracks(reviewTimeline({frames,w,h},merged,points,times,128,'keep'),new Map([erased]))
  assert.equal(block.ranges.get('0@9').from,9)
  const cut=frames.slice()
  cut[10]=new Uint8ClampedArray(n*4).fill(255)
  const stop=correctTracks(reviewTimeline({frames:cut,w,h},records,points,times,128,'keep'),new Map([erased]))
  assert.equal(stop.ranges.get('0@9').to,9,'Stop at scene cut')
  console.log('PASS segment labels, brush, erase, missed observation, per-ID isolation, key/anchor/occlusion/cut boundaries')
}

// Two independent clicks, both away from the first frame. A smaller fish
// arrives late, leaves for ~2 seconds and comes back facing the other way.
async function returnScene(tmp){
  const model=await offlineTracker()
  const rgba=(file,filter=[])=>ff(['-i','pipe:0',...filter,'-fps_mode','passthrough','-pix_fmt','rgba','-f','rawvideo','pipe:1'],
    readFileSync(new URL(file,import.meta.url)))
  const pixels=rgba('return.mp4',['-vf','scale=320:180:flags=area']),fish=rgba('koi.gif')
  assert.equal(pixels.length,72*230400)
  const frames=Array.from({length:72},(_,i)=>pixels.subarray(i*230400,(i+1)*230400))
  // Reconstruct independent labels from the original sprites for scoring.
  function iou(mask,k,id){
    const left=id?(k<53?762-30*k:-204+30*(k-53)):24+5*k
    const top=id?(k<53?19:55):178,width=id?184:240
    let common=0,total=0
    for(let p=0;p<57600;p++){
      const y=Math.floor((2*(p/320|0)+1-top)*480/width)
      let x=Math.floor((2*(p%320)+1-left)*480/width)
      if(id&&k<53)x=479-x
      const actual=mask[p]>=128
      const expected=x>=0&&x<480&&y>=0&&y<300&&fish[4*(((k+10*id)%36*300+y)*480+x)+3]>=128
      if(actual&&expected)common++
      if(actual||expected)total++
    }
    return total?common/total:1
  }
  const plan=clipTimes(0,6,'loop')
  plan.times[0]=0
  const ids=sourceIndices(frames.map((_,i)=>i/12),plan.times),samples=ids.map(i=>frames[i])
  const start=k=>ids.indexOf(k)
  function solve(seeds,count){
    const runs={1:model.group(),[-1]:model.group()},rows=new Array(samples.length)
    for(const job of bidirectionalJobs(samples,seeds,count)){
      const {k,dir,anchors,active}=job
      const result=runs[dir](samples[k],anchors,active,occupiedPixels(rows[k],active))
      mergeStep(rows,job,result)
    }
    ids.forEach((id,k)=>{
      assert.equal(rows[k],rows[start(id)])
      for(let i=0;i<count;i++)assert.ok(rows[k].items[i])
    })
    return frames.map((_,k)=>rows[start(k)])
  }
  const seeds=new Map([[start(19),[null,{x:142,y:38}]],[start(9),[{x:92,y:122},null]]])
  const rows=solve(seeds,2)
  function score(data,id,index,from,to){
    const scores=data.slice(from,to+1).map((r,k)=>iou(r.items[index].mask,k+from,id))
    const avg=scores.reduce((a,b)=>a+b,0)/scores.length
    console.log('ID',id+1,from+'..'+to,'mean IoU',avg.toFixed(4),'min',Math.min(...scores).toFixed(4))
    assert.ok(avg>.86&&Math.min(...scores)>.68)
  }
  score(rows,0,0,0,71)
  score(rows,1,1,7,28)
  score(rows,1,1,59,71)
  assert.ok(rows.slice(57,60).some(r=>r.items[1].recovered))
  const checkAbsent=(data,index)=>data.forEach(({items},k)=>{
    if(k<5||(k>=32&&k<55)){
      assert.ok(items[index].hidden&&!items[index].mask.some(Boolean),'Ghost at '+k)
    }
  })
  checkAbsent(rows,1)
  const compose=data=>composeClip(ids.map(i=>subjectPlane(data[i],320,180,128,'tidy')),320,180,plan.order,true)
  await checkAnimation(tmp,compose(rows),'classic')
  // Use measured masks and actual decoded pixels. Deliberately cut out a
  // patch on the moving fish. The brush must improve BOTH neighbors.
  const modified=rows.map((r,k)=>{
    if(k<27||k>29)return r
    const items=r.items.slice(),mask=items[0].mask.slice()
    const x=140+(k-28),y=120-2*(k-28)
    for(let v=-5;v<=5;v++)for(let u=-5;u<=5;u++)if(u*u+v*v<=25)mask[(y+v)*320+x+u]=0
    items[0]={...items[0],mask}
    return {...r,items}
  })
  const scan=reviewTimeline({w:320,h:180,frames:samples},ids.map(i=>modified[i]),seeds,plan.times,128,'tidy')
  const delta=new Int8Array(57600),p={x:140,y:120}
  paintStroke(delta,320,180,p,p,5,1)
  const fix={id:0,k:start(28),delta,seconds:.25}
  const corrected=correctTracks(scan,new Map([[editId(fix.id,fix.k),fix]]))
  assert.equal(scan.samples.length,72)
  const area=m=>m.reduce((a,v)=>a+v,0)
  for(const k of [27,28,29]){
    const gain=area(corrected.layers[k][0])-area(scan.base[k][0])
    assert.ok(gain>48,'Too little recovery at '+k+' ('+gain+')')
    assert.equal(corrected.layers[k][1],scan.base[k][1])
  }
  const leave={...fix,id:1,k:start(27),seconds:8}
  const mark={x:24,y:34},d=new Int8Array(57600)
  paintStroke(d,320,180,mark,mark,3,-1)
  leave.delta=d
  const left=correctTracks(scan,new Map([[editId(1,leave.k),leave]]))
  assert.ok(left.ranges.get(editId(1,leave.k)).to<32)
  for(let k=32;k<55;k++)assert.equal(area(left.layers[k][1]),0)
  ids.forEach((v,k)=>assert.equal(corrected.planes[k],corrected.planes[start(v)]))
  const fixedClip=composeClip(corrected.planes,320,180,plan.order,true)
  assert.equal(fixedClip.masks[0],fixedClip.masks[180])
  // Open from bytes only, then rebuild the editable timeline without a model.
  const source=new File([readFileSync(new URL('return.mp4',import.meta.url))],'双鱼.mp4',{type:'video/mp4'})
  const snapshot={...common,kind:'clip',source,result:fixedClip,options:{
    start:0,span:6,playback:'loop',level:128,clean:'tidy',mode:'multi',w:320,h:180,at:fix.k,selected:1,
    ai:{points:[...seeds],records:ids.map(i=>modified[i]),edits:[[editId(0,fix.k),fix]],
      picks:[{x:92,y:122,k:start(9)},{x:142,y:38,k:start(19)}]}}}
  const packed=await projectCodec.encode(snapshot)
  const opened=await projectCodec.decode(new Blob([await packed.arrayBuffer()]))
  const o=opened.options,a=o.ai
  assert.deepEqual(await opened.source.arrayBuffer(),await source.arrayBuffer())
  assert.equal(opened.source.name,source.name)
  assert.equal(opened.source.lastModified,source.lastModified)
  assert.equal(o.selected,1)
  assert.deepEqual(a.points,[...seeds])
  assert.deepEqual(a.picks,snapshot.options.ai.picks)
  assert.deepEqual(a.edits,snapshot.options.ai.edits)
  assert.equal(new Set(a.records).size,72)
  assert.equal(opened.result.masks[0],opened.result.masks[180])
  assert.deepEqual(opened.result.masks,fixedClip.masks)
  const timeline=reviewTimeline({w:320,h:180,frames:samples},a.records,new Map(a.points),plan.times,o.level,o.clean)
  const recomputed=correctTracks(timeline,new Map(a.edits))
  assert.deepEqual(recomputed.planes,corrected.planes)
  assert.deepEqual(recomputed.review,corrected.review)
  assert.deepEqual(correctTracks(timeline,new Map()).planes,correctTracks(scan,new Map()).planes)
  await checkAnimation(tmp,opened.result,'classic')
  console.log('PASS .nglyph reloaded and re-edited without inference, bytes',packed.size)
  console.log('PASS measured fish repair, two neighbors, no ghost after exit, repeated frames and compressed corrected clip')
  // One click AFTER the return must recover the earlier visit in reverse.
  const single=solve(new Map([[start(64),[{x:109,y:56}]]]),1)
  checkAbsent(single,0)
  score(single,1,0,8,24)
  score(single,1,0,59,71)
  const solo=compose(single)
  assert.equal(solo.missing,0)
  assert.ok(!solo.masks[0].some(Boolean)&&!solo.masks[start(42)].some(Boolean))
  assert.ok(solo.masks[start(13)].some(Boolean))
  await checkAnimation(tmp,solo,'classic')
  // Corrections preserve earlier clicks and reset at each new seed.
  const tiny=frames.slice(0,7)
  const jobs=bidirectionalJobs(tiny,new Map([[1,[{x:10}]],[5,[{x:20}]]]),1)
  assert.deepEqual(jobs.map(j=>[j.k,j.dir,j.anchors[0]?.x||0]),
    [[1,1,10],[2,1,0],[3,1,0],[5,1,20],[6,1,0],[5,-1,20],[4,-1,0],[1,-1,10],[0,-1,0]])
  assert.throws(()=>bidirectionalJobs(tiny,new Map(),1),/点选帧/)
  assert.ok(composeClip([new Uint8Array(57600)],320,180,[0],true).error)
  console.log('PASS bidirectional tracking, late arrival, long absence, return, blank spans and corrections')
}

const common={title:'测试 · 원본',kind:'horse',seed:4294967295,dir:-1,frame:239,size:93,style:'lateral',grain:'8'}
// The password exists only for the lifetime of this test.
async function protectionChecks(){
  // This public fixture contains only the repository's existing two-fish demo.
  const demo=readFileSync(new URL('./crossing-locked.nglyph',import.meta.url))
  const sample=await projectLock.unlock(new Blob([demo]),'NoiseGlyph-Demo')
  assert.deepEqual(sample.bundle.rows.map(r=>r.label),['双鱼原版','保存修正'])
  assert.equal(sample.p.options.ai.edits.length,1)
  const secret='跨设备 🔒 '+crypto.randomUUID()
  const source=readFileSync(new URL('./crossing.nglyph',import.meta.url))
  const history=readFileSync(new URL('./crossing-history.nglyph',import.meta.url))
  const asset=readFileSync(new URL('./crossing.mp4',import.meta.url))
  for(const buffer of [source,history]){
    const plain=new Blob([buffer])
    assert.equal(await projectLock.inspect(plain),null)
    const file=await projectLock.seal(plain,secret)
    assert.equal(file.size,plain.size+48+16)
    const bytes=Buffer.from(await file.arrayBuffer())
    assert.equal(bytes[4],3)
    assert.equal(bytes.readUInt32LE(12),600000)
    assert.equal(bytes.includes(asset.subarray(0,64)),false)
    assert.equal(bytes.includes('crossing.mp4'),false)
    assert.equal(bytes.includes('双鱼'),false)
    assert.equal(bytes.includes(secret),false)
    // Check file interoperability with the independent Node crypto API.
    const key=pbkdf2Sync(secret,bytes.subarray(20,36),600000,32,'sha256')
    const cipher=createDecipheriv('aes-256-gcm',key,bytes.subarray(36,48))
    cipher.setAAD(bytes.subarray(0,48));cipher.setAuthTag(bytes.subarray(-16))
    assert.deepEqual(Buffer.concat([cipher.update(bytes.subarray(48,-16)),cipher.final()]),buffer)
    const {p,bundle}=await projectLock.unlock(file,secret)
    assert.deepEqual(Buffer.from(await p.source.arrayBuffer()),asset)
    assert.equal(p.options.ai.picks.length,2)
    assert.equal(p.options.ai.edits.length,1)
    assert.deepEqual(bundle?.rows.map(r=>r.label),buffer===source?undefined:['双鱼原版','保存修正'])
    assert.equal(bundle?.rows[1].load().options.ai.edits.length,buffer===source?undefined:0)
    const second=await projectLock.seal(plain,secret)
    assert.notDeepEqual(await file.arrayBuffer(),await second.arrayBuffer())
    await assert.rejects(projectLock.unlock(file,crypto.randomUUID()),/密码错误/)
    await assert.rejects(projectLock.unlock(file.slice(0,-1),secret))
    await assert.rejects(projectLock.unlock(new Blob([file,'x']),secret))
    for(const at of [5,8,12,16,20,36,52,bytes.length-1]){
      const changed=Buffer.from(bytes);changed[at]^=1
      await assert.rejects(projectLock.unlock(new Blob([changed]),secret))
    }
  }
  const data=await projectCodec.decode(new Blob([source]))
  const large=new File([asset,new Uint8Array(8*1024*1024)],'big.mp4')
  const plain=await projectCodec.encode({...data,source:large})
  const file=await projectLock.seal(plain,secret)
  assert.equal(file.size,plain.size+48+16*3)
  const restored=await projectLock.unlock(file,secret)
  assert.deepEqual(await restored.p.source.arrayBuffer(),await large.arrayBuffer())
  // Local snapshots are independent of exported files. Check reconstruction
  // in a fresh session, block boundaries and authenticated object identity.
  const id=crypto.randomUUID(),salt=crypto.getRandomValues(new Uint8Array(16))
  const local=await projectLock.localCipher(secret,id,salt)
  const fresh=await projectLock.localCipher(secret,id,salt)
  const ref='media/'+crypto.randomUUID()
  const encrypted=await local.seal(large,ref)
  assert.equal(encrypted.size,large.size+3*28)
  assert.deepEqual(await (await fresh.open(encrypted,ref)).arrayBuffer(),await large.arrayBuffer())
  await assert.rejects(fresh.open(encrypted,'snapshot/'+ref.split('/')[1]))
  await assert.rejects(fresh.open(encrypted.slice(0,-1),ref))
  const chunk=4*1024*1024
  const boundary=large.slice(0,chunk)
  const part=await local.seal(boundary,ref)
  assert.equal(part.size,chunk+28)
  assert.deepEqual(await (await fresh.open(part,ref)).arrayBuffer(),await boundary.arrayBuffer())
  assert.notDeepEqual(await part.slice(0,12).arrayBuffer(),await encrypted.slice(0,12).arrayBuffer())
  // Exercise both independent recipients and reset without the old password.
  const {pub,blob:backup}=await projectLock.makeBackup()
  const credential=await projectLock.loadBackup(backup,pub)
  assert.equal(credential.privateKey.extractable,false)
  await assert.rejects(projectLock.loadBackup(backup.slice(0,-1),pub))
  const other=await projectLock.makeBackup()
  await assert.rejects(projectLock.loadBackup(other.blob,pub))
  const wrong=await projectLock.loadBackup(other.blob,other.pub)
  const reset=crypto.randomUUID()
  for(const payload of [plain,new Blob([history])]){
    const file=await projectLock.seal(payload,secret,signal,undefined,pub)
    const header=await projectLock.inspect(file)
    assert.equal(header[4],4)
    assert.deepEqual(projectLock.filePublic(header),pub)
    const encoded=Buffer.from(await file.arrayBuffer())
    // PKCS#8 also contains the public modulus. Check the private tail and entire backup.
    assert.ok(!encoded.includes(Buffer.from(await backup.slice(-160,-32).arrayBuffer())))
    assert.ok(!encoded.includes(Buffer.from(await backup.arrayBuffer())))
    assert.equal((await projectLock.unlock(file,secret)).p.title,(await projectLock.unlock(file,credential)).p.title)
    await assert.rejects(projectLock.unlock(file,wrong))
    await assert.rejects(projectLock.unlock(file,crypto.randomUUID()))
    const copy=await projectLock.rotateFile(file,credential,reset,reset,signal,()=>{},other.pub)
    await assert.rejects(projectLock.unlock(copy,credential))
    await assert.rejects(projectLock.unlock(copy,secret))
    assert.equal((await projectLock.unlock(copy,wrong)).p.title,(await projectLock.unlock(copy,reset)).p.title)
    const damaged=new Blob([file.slice(0,-1),new Uint8Array([new Uint8Array(await file.slice(-1).arrayBuffer())[0]^1])])
    await assert.rejects(projectLock.unlock(damaged,credential))
  }
  const protectedLocal=await projectLock.localCipher(secret,id,salt,null,pub)
  const localReader=await projectLock.localCipher(credential,id,salt,protectedLocal.box)
  const localBody=await protectedLocal.seal(large,ref)
  assert.ok(await projectCodec.equalFiles(await localReader.open(localBody,ref),large))
  await assert.rejects(projectLock.localCipher(wrong,id,salt,protectedLocal.box))
  await assert.rejects(projectLock.localCipher(credential,id,salt))
  await assert.rejects(projectLock.unlock(new Blob([demo]),credential))
  console.log('PASS independent recovery keys, reset, replacement, corrupted input, multi-block local and portable projects')
  console.log('PASS encrypted local objects, fresh session, identity, exact block boundary, large media and truncation')
  const stop=new AbortController()
  await assert.rejects(projectLock.unlock(file,secret,stop.signal,s=>{
    if(s.includes('2 / 3'))stop.abort()
  }),{name:'AbortError'})
  await assert.rejects(projectLock.seal(plain,'        '))
  await assert.rejects(projectLock.seal(plain,'short'))
  const classic=await projectCodec.encode({...common,pace:'16',facing:'left',source:null})
  const accented=await projectLock.seal(classic,secret+'e\u0301')
  assert.equal((await projectLock.unlock(accented,secret+'é')).p.kind,'horse')
  console.log('PASS encrypted v1/v2, fresh salt, independent decryption, unicode, multi-block, cancellation and error handling')
}

async function projectChecks(){
  const p={...common,pace:'16',facing:'left',source:null}
  const packed=await projectCodec.encode(p)
  assert.deepEqual(await projectCodec.decode(packed),p)
  const data=new Uint8Array(await packed.arrayBuffer())
  for(const i of [0,4,6,15,24,data.length-1]){
    const bad=data.slice();bad[i]^=2
    await assert.rejects(projectCodec.decode(new Blob([bad])))
  }
  await assert.rejects(projectCodec.decode(packed.slice(0,-1)))
  for(const bad of [{seed:-1},{title:'../a'},{style:'invalid'},{size:NaN},{frame:240}]){
    await assert.rejects(projectCodec.encode({...p,...bad}))
  }
  const round=async data=>projectCodec.decode(await projectCodec.encode({...common,...data}))
  const bitmap=new Uint8Array(57600);bitmap[7]=1
  const drawing={...common,kind:'paint',source:null,bitmap,width:21,
    strokes:[{kind:'clear'},{kind:'pen',width:5,points:[[1,9],[11,17]]}]}
  assert.deepEqual(await round(drawing),drawing)
  const source=new File([new Uint8Array([4,8,15,16])],'图.png',{type:'image/png'})
  const image={kind:'image',source,w:1,h:1,rgba:new Uint8ClampedArray([255,9,0,48]),cut:'alpha',level:88,clean:'1'}
  assert.deepEqual((await round(image)).rgba,image.rgba)
  const text={kind:'text',source:null,text:'風\nسلام',lang:'auto',family:'sans',weight:'700'}
  assert.deepEqual(await round(text),{...common,...text})
  const custom=await round({...text,family:'embedded',source:new File([source],'A.ttf')})
  assert.deepEqual(await custom.source.arrayBuffer(),await source.arrayBuffer())
  const clip={kind:'clip',source,options:{start:0,span:2,playback:'bounce',mode:'auto',clean:'keep',
    level:128,w:320,h:180,at:210},result:{masks:Array(240).fill(bitmap)}}
  const out=await round(clip)
  assert.equal(out.result.masks[239],out.result.masks[0])
  assert.deepEqual(out.result.masks[0],bitmap)
  assert.equal(out.options.at,210)
  assert.equal(out.result.allowEmpty,false)
  await assert.rejects(round({...clip,options:{...clip.options,mode:'ai'}}))
  // Cross-version fixture exported by the production HTML in an offline browser.
  const fixture=readFileSync(new URL('./crossing.nglyph',import.meta.url))
  const opened=await projectCodec.decode(new Blob([fixture]))
  const ai=opened.options.ai
  assert.deepEqual(Buffer.from(await opened.source.arrayBuffer()),readFileSync(new URL('./crossing.mp4',import.meta.url)))
  assert.deepEqual([opened.frame,opened.size,opened.style,opened.grain,opened.seed,opened.dir],
    [13,105,'classic','8',95731,1])
  assert.equal(ai.picks.length,2)
  assert.equal(new Set(ai.records).size,36)
  assert.equal(ai.edits[0][0],'0@13')
  assert.ok(ai.edits[0][1].delta.includes(-1)&&ai.edits[0][1].delta.includes(1))
  const again=await round(opened)
  assert.deepEqual(again.options,opened.options)
  assert.deepEqual(again.result.masks,opened.result.masks)
  // v1 remains the default. v2 must work even if two handles to one
  // original have different names, and for different bytes under one name.
  const item=(state,label='编辑')=>({label,time:123456,keep:true,load:async()=>state})
  const pack=(state,older)=>projectCodec.pack(state,older.map(s=>item(s)))
  assert.deepEqual(await (await pack(p,[])).arrayBuffer(),await packed.arrayBuffer())
  assert.deepEqual((await projectCodec.openProject(packed)).p,p)
  const renamed=new File([opened.source],'另一个名字.mp4',{lastModified:42})
  const variant={...again,source:renamed,style:'counter'}
  const archive=await pack(opened,[variant,again])
  const {p:current,bundle}=await projectCodec.openProject(archive)
  assert.deepEqual(current.options,opened.options)
  assert.equal(bundle.originals,1)
  assert.ok(bundle.reused>=2*(36*2+1))
  assert.ok(archive.size<fixture.length*1.1)
  assert.equal(bundle.rows[0].load().source.name,renamed.name)
  assert.equal(bundle.rows[0].load().source.lastModified,42)
  assert.deepEqual(bundle.rows[1].load().options,opened.options)
  const copy=bundle.rows[0].load()
  copy.options.ai.edits[0][1].delta.fill(0)
  copy.result.masks[0].fill(1)
  assert.deepEqual(current.options,opened.options)
  assert.deepEqual(bundle.rows[0].load().result.masks,opened.result.masks)
  const other=new File([new Uint8Array([1,2,3,4])],source.name,{type:source.type})
  const draft={...opened,options:{...opened.options,ai:null,waiting:ai.picks}}
  const mixed=await pack(drawing,[p,{...common,...text},custom,{...common,...image,source:other},draft])
  const mix=await projectCodec.openProject(mixed)
  assert.deepEqual(mix.p,drawing)
  assert.equal(mix.bundle.originals,3)
  assert.deepEqual(mix.bundle.rows[0].load(),p)
  assert.equal(mix.bundle.rows[1].load().text,text.text)
  assert.deepEqual(await mix.bundle.rows[2].load().source.arrayBuffer(),await source.arrayBuffer())
  assert.deepEqual(await mix.bundle.rows[3].load().source.arrayBuffer(),await other.arrayBuffer())
  assert.deepEqual(mix.bundle.rows[4].load().options.waiting,ai.picks)
  const images=await pack({...common,...image},[{...common,...image,source:other}])
  const pair=(await projectCodec.openProject(images)).bundle
  assert.equal(pair.originals,2)
  assert.equal(pair.planes,1)
  assert.equal(pair.reused,1)
  await assert.rejects(pack(draft,[opened]))
  await assert.rejects(pack(p,Array(65).fill(p)))
  assert.equal((await projectCodec.openProject(await pack(p,Array(64).fill(p)))).bundle.rows.length,64)
  await assert.rejects(projectCodec.openProject(archive.slice(0,-1)))
  const binary=Buffer.from(await archive.arrayBuffer())
  for(const i of [0,4,5,6,8,12,16,20,24,binary.length-5,binary.length-1]){
    const bad=Buffer.from(binary);bad[i]^=16
    await assert.rejects(projectCodec.openProject(new Blob([bad])))
  }
  // Rebuild a raw v2 file with a valid checksum to test structural validation
  // beyond the outer CRC, including a malformed *historical* entry.
  function rebuild(change){
    const header=Buffer.from(binary.subarray(0,24)),end=24+header.readUInt32LE(12)
    const raw=gunzipSync(binary.subarray(24,end)),len=header.readUInt32LE(8)
    const m=JSON.parse(raw.subarray(0,len))
    change(m)
    const json=Buffer.from(JSON.stringify(m)),total=json.length+raw.length-len
    header[5]=0
    header.writeUInt32LE(json.length,8);header.writeUInt32LE(total,12);header.writeUInt32LE(total,16)
    const body=Buffer.concat([header,json,raw.subarray(len),binary.subarray(end,-4)])
    let crc=-1
    for(const b of body){
      crc^=b
      for(let k=0;k<8;k++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)
    }
    const tail=Buffer.alloc(4);tail.writeUInt32LE(~crc>>>0)
    return new Blob([body,tail])
  }
  assert.deepEqual((await projectCodec.openProject(rebuild(()=>{}))).p.options,opened.options)
  for(const change of [
    m=>m.entries[1].refs.pop(), m=>m.entries[2].refs[0]=999999,
    m=>m.entries[2].meta.file.name='../private', m=>m.entries[1].asset=4,
    m=>m.entries[1].keep='yes', m=>m.media[0]++, m=>m.sizes[0]--,
    m=>m.entries[1].meta.options.ai.edits[0][1].k=999
  ])await assert.rejects(projectCodec.openProject(rebuild(change)))
  const cancel=new AbortController()
  await assert.rejects(projectCodec.pack(opened,[item(again)],()=>cancel.abort(),undefined,cancel.signal),{name:'AbortError'})
  await assert.rejects(projectCodec.openProject(archive,cancel.signal),{name:'AbortError'})
  const sample=readFileSync(new URL('./crossing-history.nglyph',import.meta.url))
  const imported=await projectCodec.openProject(new File([sample],'history.nglyph'))
  assert.deepEqual(imported.bundle.rows.map(r=>r.label),['双鱼原版','保存修正'])
  assert.deepEqual(imported.p.options,opened.options)
  assert.deepEqual(imported.bundle.rows[0].load().options,opened.options)
  assert.equal(imported.bundle.rows[1].load().options.ai.edits.length,0)
  assert.equal(imported.bundle.originals,1)
  assert.equal(imported.bundle.reused,211)
  assert.equal(imported.p.size,55)
  assert.equal(imported.p.style,'counter')
  console.log('PASS portable history, mixed projects, exact deduplication, isolated edits, invalid references and size limits')
  const badKey={...ai,edits:[['0@0',ai.edits[0][1]]]}
  await assert.rejects(round({...opened,options:{...opened.options,ai:badKey}}))
  console.log('PASS offline project modes, checksums, limits, incompatible versions and truncation')
}

const tmp=mkdtempSync(join(tmpdir(),'noiseglyph-art-'))
try{
  await projectChecks()
  await protectionChecks()
  correctionChecks()
  const bidiOnly=process.argv.includes('--bidi')||process.argv.includes('--repair')
  if(bidiOnly||process.argv.includes('--full'))await returnScene(tmp)
  const multiOnly=process.argv.includes('--multi')
  if(multiOnly||process.argv.includes('--full'))await multiScene(tmp)
  if(process.argv.includes('--davis'))await davisSample(process.argv[process.argv.indexOf('--davis')+1])
  if(process.argv.includes('--ai')||process.argv.includes('--full'))await aiScene(tmp)
  if(!bidiOnly&&!multiOnly&&!process.argv.includes('--ai')&&!process.argv.includes('--davis'))await runClips(tmp)
  if(!bidiOnly&&!multiOnly&&!process.argv.includes('--clips-only')&&!process.argv.includes('--ai')&&!process.argv.includes('--davis')){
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

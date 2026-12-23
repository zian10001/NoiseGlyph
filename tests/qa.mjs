// Run with Node.js 20+ and ffmpeg (with libx264) on PATH. No dependencies or network.
import {readFileSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8')
assert.ok(html.indexOf('charset="utf-8"')<1024)
assert.doesNotMatch(html,/<(?:link|script|img)\b[^>]+(?:href|src)=["']https?:/i)
const js=html.split('<script>')[1].split('</script>')[0]
new Function(js)
const lib=js.slice(0,js.indexOf('const byId=')).trim()+
  '\n'+js.slice(js.indexOf('// Non-fragmented ISO'),js.indexOf('// Keep decoding,'))
const {initialData,makeTexture,raster,styles,encodeMovie,readMovie,findInk,measureTarget,quickBaseline}=
 new Function('return '+lib+';return {initialData,makeTexture,raster,styles,encodeMovie,readMovie,findInk,measureTarget,quickBaseline}})()')()
const orig=initialData(js.match(/initialData\('([^']+)'\)/)[1])
const mask=orig.ink.map(x=>+(x!==2)),signal=new AbortController().signal
const dir=mkdtempSync(join(tmpdir(),'noiseglyph-'))
const ff=(args,input)=>execFileSync('ffmpeg',['-v','error','-y',...args],{input,maxBuffer:4e7})
function decode(bytes){
 const movie=readMovie(new Uint8Array(bytes).buffer)
 assert.deepEqual([movie.width,movie.height,movie.fps,movie.count,movie.duration],[1280,720,30,240,8])
 const y=ff(['-i','pipe:0','-vf','scale=320:180:flags=area:out_range=full,format=gray','-f','rawvideo','pipe:1'],bytes)
 assert.equal(y.length,240*57600)
 const frames=Array.from({length:240},(_,j)=>y.subarray(j*57600,(j+1)*57600))
 const motion=findInk(frames)
 return {frames,movie,motion,baseline:motion.good?quickBaseline(frames,motion.mask,motion):0}
}
const measure=(target,source=null)=>measureTarget(target,source,mask,false,signal,()=>{})
const refresh=t=>({...t,motion:findInk(t.frames)})
async function faults(clean){
 const t={...clean,frames:clean.frames.map(f=>Buffer.from(f))}
 const patch=(j,fn)=>{for(let i=0;i<57600;i++)if(mask[i])t.frames[j][i]=fn(i,t.frames[j][i])}
 for(const n of [4,90,218])patch(n,()=>255)
 for(const n of [48,133])patch(n,(_,v)=>v*.4+76)
 patch(166,(i,v)=>i%320<85?16:v)
 const r=await measure(refresh(t))
 assert.deepEqual(r.suspect.map(k=>k+1),[5,49,91,134,167,219])
 const hold=clean.frames.slice()
 for(let j=81;j<=92;j++)hold[j]=hold[80]
 const h=await measure(refresh({...clean,frames:hold}))
 assert.ok(h.sustained);assert.deepEqual([h.hold.start+1,h.hold.end+1],[81,93])
 const freeze=await measure(refresh({...clean,frames:hold.fill(hold[0])}))
 assert.ok(freeze.weak&&freeze.pick.uncertain&&freeze.duplicates===239)
 console.log('PASS · intentional leaks, short hold and frozen clip')
}
async function run(style,sign,large,checkCompression){
 const s=makeTexture(mask,12345,sign,style,large)
 const bytes=await encodeMovie(s,()=>{},()=>false)
 const raw=decode(bytes)
 assert.ok(raw.motion.good)
 assert.ok(Math.abs(raw.movie.mbps-1.5)<.08)
 for(let j=0;j<240;j++){
   const pixels=raster(s,j)
   assert.ok(raw.frames[j].every((v,i)=>v===pixels[i]*255),'Decoded cell mismatch at '+j)
 }
 const r=await measure(raw)
 assert.equal(r.suspect.length,0)
 assert.ok(r.retention>95&&r.retention<106)
 let extra=''
 if(checkCompression){
   const dst=join(dir,'transcoded.mp4')
   ff(['-i','pipe:0','-an','-c:v','libx264','-threads','4','-r','30','-g','60','-b:v','1500k','-maxrate','1500k','-minrate','1500k','-bufsize','1500k','-x264-params','nal-hrd=cbr','-movflags','+faststart',dst],bytes)
   const after=decode(readFileSync(dst)),q=await measure(after,raw)
   assert.ok(after.motion.good&&q.pick.sim>.90&&!q.pick.uncertain)
   assert.ok(q.retention>85&&Math.abs(after.movie.mbps-1.5)<.12)
   assert.equal(q.suspect.length,0)
   extra=' · x264 '+after.movie.mbps.toFixed(3)+' Mbps · '+q.retention.toFixed(2)+'% · peak '+q.rows[q.worst].risk.toFixed(2)
 }
 console.log('PASS',style,sign,s.block*4+'px',raw.movie.mbps.toFixed(3)+' Mbps'+extra)
 if(style==='classic'&&!large&&sign===1)await faults(raw)
}
try{
 assert.throws(()=>readMovie(new ArrayBuffer(32)))
 assert.equal(await encodeMovie({...orig,bg:320,fg:0},()=>{},()=>true),null)
 const full=process.argv.includes('--full')
 for(const name of Object.keys(styles)){
   await run(name,1,false,true)
   if(full){
     await run(name,-1,false,false)
     if(name!=='pixel'){await run(name,1,true,true);await run(name,-1,true,false)}
   }
 }
}finally{rmSync(dir,{force:true,recursive:true})}

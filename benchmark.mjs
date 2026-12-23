// MIT · NoiseGlyph NG-1. Node 20+, FFmpeg with libx264. No npm dependencies.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

// Run the actual offline encoder, detector and report writer, not a second
// implementation. The only executed code comes from this checkout.
const html = readFileSync(new URL('./index.html', import.meta.url), 'utf8')
const js = html.split('<script>')[1].split('</script>')[0]
const lib = js.slice(0, js.indexOf('const byId=')).trim() + '\n' +
  js.slice(js.indexOf('// Non-fragmented ISO'), js.indexOf('// Keep decoding,'))
const { initialData, ngReel, ngFrame, ngEncode, ngCheckTiming, ngAssess, ngReport, readMovie } =
  new Function('return ' + lib +
    ';return {initialData,ngReel,ngFrame,ngEncode,ngCheckTiming,ngAssess,ngReport,readMovie}})()')()
const reel = ngReel(initialData(js.match(/const original=initialData\('([^']+)'\)/)[1]))
const signal = new AbortController().signal
const noop = () => {}
const ff = (...args) => execFileSync('ffmpeg', ['-v','error','-nostdin',...args], {maxBuffer: 32e6})
const encode = () => ngEncode(reel, signal, noop)
const assess = clip => ngAssess(reel, clip, signal, noop)

function decode(path) {
  const movie = readMovie(new Uint8Array(readFileSync(path)).buffer)
  ngCheckTiming(movie)
  const pixels = ff('-f','mov','-i',resolve(path),'-map','0:v:0','-vf','scale=320:180:flags=area:out_range=full,format=gray',
    '-fps_mode','passthrough','-frames:v','241','-f','rawvideo','pipe:1')
  assert.equal(pixels.length, 240*57600)
  const frames = Array.from({length:240}, (_,k) => pixels.subarray(k*57600,(k+1)*57600))
  return {movie, frames, precise:true}
}

async function regression(dir) {
  const path = join(dir, 'NG-1.mp4')
  const video = await encode()
  assert.equal(video.length, 1504436, 'NG-1 bitstream size changed')
  writeFileSync(path, video)
  const clean = decode(path)
  for (const [i, frame] of clean.frames.entries()) {
    const ref = ngFrame(reel, i)
    assert.ok(frame.every((pixel,j) => pixel === 255*ref[j]), 'Grid mismatch at frame '+(i+1))
  }
  const embedded = html.match(/<script id="ng1sample" type="application\/octet-stream">([^<]+)<\/script>/)[1]
  const samplePath = join(dir, 'stress.mp4')
  writeFileSync(samplePath, Buffer.from(embedded, 'base64'))
  const sample = await assess(decode(samplePath))
  assert.equal(sample.best, 'D')
  assert.ok(sample.rows[0].suspects.length>0 && !sample.rows[3].suspects.length)
  const raw = await assess(clean)
  assert.equal(raw.best, null)
  assert.ok(raw.exact && raw.rows.every(q => !q.suspects.length && q.aligned===60))
  assert.throws(() => ngCheckTiming({...clean.movie, count:239}))
  const wrong = clean.frames.slice(60).concat(clean.frames.slice(0,60))
  await assert.rejects(assess({...clean, frames:wrong}), /不匹配/)
  // Simulate a repeat and a one-frame exposed glyph. Both sections must
  // be excluded. The absolute frame numbers in the report are one-based.
  const changed = clean.frames.slice()
  changed[9] = changed[8]
  changed[65] = changed[65].map((v,j) => reel[1].ink[j]!==2 ? 255 : v)
  const damaged = await assess({...clean, frames:changed})
  assert.equal(damaged.rows[0].duplicates,1)
  assert.deepEqual(damaged.rows[1].suspects,[66])
  assert.ok(['C','D'].includes(damaged.best))
  assert.equal((await assess({...clean, frames:changed, precise:false})).best,null)
  assert.equal((await assess({...clean, frames:changed, targetMbps:0.5})).best,null)
  console.error('PASS · 240 frames, original, timing, wrong clip, repeat, exposure, imprecise decode, bitrate mismatch')
  const tests = []
  for (const [width,kbps] of [[1280,1500],[640,500]]) {
    const out = join(dir, width+'.mp4')
    const rate = kbps+'k'
    ff('-i',path,'-vf','scale='+width+':-2','-an','-c:v','libx264','-threads','1','-r','30','-g','60',
      '-b:v',rate,'-maxrate',rate,'-minrate',rate,'-bufsize',rate,'-x264-params','nal-hrd=cbr:sync-lookahead=0',
      '-movflags','+faststart',out)
    const r = await assess({...decode(out), targetMbps:kbps/1000})
    assert.ok(!r.exact && !r.offTarget && r.rows.every(q=>q.risks.length===60))
    if (width===1280) assert.ok(r.rows.every(q=>!q.suspects.length && q.retention>90))
    else assert.ok(r.rows.slice(2).some(q=>q.retention>r.rows[0].retention))
    const report = ngReport(r,'ffmpeg')
    assert.ok(!/filename|pixels|mask|still|风清气正/i.test(JSON.stringify(report)))
    tests.push(report)
    console.error(width+'px · '+r.video.mbps.toFixed(3)+' Mbps · '+(r.best||'review'))
    for (const q of r.rows) console.error(q.id, q.suspects.length+'/60', q.retention.toFixed(2)+'%', 'peak', q.peak.toFixed(2))
  }
  return tests
}

const [action, file] = process.argv.slice(2)
if (!action) {
  const dir = mkdtempSync(join(tmpdir(),'noiseglyph-'))
  try { console.log(JSON.stringify(await regression(dir), null, 2)) }
  finally { rmSync(dir,{recursive:true,force:true}) }
} else if (action==='--make' && file) {
  writeFileSync(file, await encode(), {flag:'wx'})
} else if (action==='--sample' && file) {
  const data = html.match(/<script id="ng1sample" type="application\/octet-stream">([^<]+)<\/script>/)[1]
  writeFileSync(file, Buffer.from(data, 'base64'), {flag:'wx'})
} else if (action==='--check' && file) {
  console.log(JSON.stringify(ngReport(await assess(decode(file)), 'file'), null, 2))
} else {
  console.error('node benchmark.mjs [--make new.mp4 | --sample stress.mp4 | --check received.mp4]')
  process.exitCode = 2
}

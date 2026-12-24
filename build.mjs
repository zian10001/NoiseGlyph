// Both editions run directly from disk. The AI edition is the source of truth.
// Strip explicitly delimited optional CSS, markup, JS and embedded assets.
// Usage: node build.mjs [--check] (Node 20+; no packages or network).
import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8')
const full=read('NoiseGlyph-AI.html')
const slim=full.replace(/(?:<!-- AI:BEGIN -->|\/\* AI:BEGIN \*\/)[\s\S]*?(?:<!-- AI:END -->|\/\* AI:END \*\/)/g,'')
  .replaceAll('支持单主体和多主体 AI 跟踪','透明背景、颜色或运动提取')
assert.ok(!/AI:BEGIN|AI:END|MagicTouch|aiModel|new Worker\(|id="repairDialog"/.test(slim))
assert.ok(slim.length<1500000 && full.includes('id="aiModel"'))
for(const page of [full,slim])new Function(page.split('<script>')[1].split('</script>')[0])
if(process.argv.includes('--check'))assert.ok(read('index.html')===slim,'Run node build.mjs to sync the standard edition')
else writeFileSync(new URL('index.html',import.meta.url),slim)
console.log('NoiseGlyph 2.0 · standard',Buffer.byteLength(slim),'bytes · AI',Buffer.byteLength(full),'bytes')

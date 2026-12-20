import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const sha=buf=>createHash('sha256').update(buf).digest('hex')
// 로컬 시연 서버에서 허용한 고정 공개 파일만 받는다. 수신한 본문은 저장하지 않는다.
const weights=readFileSync(new URL('../src/features/chat/deviceWeights.ts',import.meta.url),'utf8')
const hashes=weights.match(/[0-9a-f]{64}/g)
assert.equal(hashes?.length,19)
const model=hashes[18]
for (const port of [5179,5194]) {
  const base='http://127.0.0.1:'+port
  const get=async path=>{
    const r=await fetch(base+path,{redirect:'error',signal:AbortSignal.timeout(30000)})
    assert.equal(r.status,200)
    assert.equal(r.headers.get('cache-control'),'no-store')
    return r
  }
  const index=await (await get('/korea/index.json')).json()
  const meta=Buffer.from(await (await get('/korea/terrain/index.json')).arrayBuffer())
  assert.equal(sha(meta),index.terrain)
  for (const [path,digest] of [['/korea/terrain/507-149.bin',JSON.parse(meta).tiles['507-149']],['/chat-model/qwen3-ac2d9771/part-18.bin',model]]) {
    const partial=(await get(path)).body.getReader()
    const first=(await partial.read()).value.byteLength
    await partial.cancel()
    const b=Buffer.from(await (await get(path)).arrayBuffer())
    assert.ok(first>0&&first<b.length)
    assert.equal(sha(b),digest)
    console.log(port,path,first,b.length,'SHA OK')
  }
}

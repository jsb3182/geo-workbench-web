// 별도 포트의 실제 HTTP 상류를 써서 응답 도중의 지연과 소켓 취소를 검사한다.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {test} from 'node:test'
import {publicAssets} from './publicAssets.ts'

async function listen(server){
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  return 'http://127.0.0.1:'+server.address().port
}
test('88 타일과 기기 모델 모두 전송 중단·지연·크기 초과 이후 후속 요청을 처리한다',async()=>{
  let mode='ok',handler
  const get=global.fetch
  const paths=['/korea/terrain/507-149.bin','/chat-model/qwen3-ac2d9771/part-18.bin']
  const backend=createServer((req,res)=>{
    if(mode==='ok')return res.end('verified')
    if(mode==='limit')return res.end(Buffer.alloc(24*1024*1024+1))
    if(mode==='nohead')return
    res.write('part')
    if(mode==='broken')setTimeout(()=>res.destroy(),60)
  })
  const upstream=await listen(backend)
  publicAssets({middlewares:{use(fn){handler=fn}}})
  const proxy=createServer((req,res)=>handler(req,res,()=>res.writeHead(404).end()))
  const base=await listen(proxy),signals=[]
  global.fetch=(url,options)=>{
    const u=new URL(url)
    assert.equal(u.origin,'https://geo-workbench-33r.pages.dev')
    assert.ok(paths.includes(u.pathname))
    assert.equal(u.search,'')
    assert.equal(options.headers,undefined)
    assert.equal(options.redirect,'error')
    signals.push(options.signal)
    return get(upstream+u.pathname,options)
  }
  try{
    for(const path of [paths[0]+'?q=blocked','/chat-model/qwen3-ac2d9771/part-19.bin','/korea/terrain/foo.bin']){
      assert.equal((await get(base+path)).status,404)
    }
    assert.equal(signals.length,0)
    for(const next of ['broken','cancel','limit','stall','nohead']){
      mode=next
      const start=Date.now(),at=signals.length
      await Promise.all(paths.map(async path=>{
        if(next==='cancel'){
          const abort=new AbortController()
          const result=await get(base+path,{signal:abort.signal})
          const reader=result.body.getReader()
          assert.equal((await reader.read()).done,false)
          abort.abort()
          await assert.rejects(reader.read())
        }else if(next==='nohead'){
          assert.equal((await get(base+path)).status,503)
        }else await assert.rejects(async()=>(await get(base+path)).arrayBuffer())
      }))
      for(let i=0;i<100&&!signals.slice(at).every(v=>v.aborted);i++)await new Promise(r=>setTimeout(r,10))
      assert.equal(signals.length-at,2)
      assert.ok(signals.slice(at).every(v=>v.aborted))
      if(next==='stall'||next==='nohead')assert.ok(Date.now()-start>=24900&&Date.now()-start<30000)
      mode='ok'
      for(const path of paths){
        const response=await get(base+path,{headers:{Cookie:'fixture'}})
        assert.equal(response.headers.get('cache-control'),'no-store')
        assert.equal(await response.text(),'verified')
      }
      console.log(next,'후속 정상 응답 2개',Date.now()-start,'ms')
    }
  }finally{
    global.fetch=get
    for(const server of [proxy,backend]){server.closeAllConnections();server.close()}
  }
})

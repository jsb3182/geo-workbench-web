// 외부 서버 대신 통제된 응답을 사용한다. 브라우저와 같은 HTTP 종료 신호를 재현한다.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {test} from 'node:test'
import {publicAssets} from './publicAssets.ts'

test('공개 자료 경로와 전송 중단을 제한하며 다음 요청을 받을 수 있다',async()=>{
  let handle
  publicAssets({middlewares:{use(fn){handle=fn}}},120)
  const server=createServer((req,res)=>handle(req,res,()=>res.writeHead(404).end()))
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const get=global.fetch,addr='http://127.0.0.1:'+server.address().port
  const url=addr+'/korea/index.json'
  let calls=0,mode='normal',signal
  global.fetch=async(path,options)=>{
    calls++
    assert.equal(path,'https://geo-workbench-33r.pages.dev/korea/index.json')
    assert.equal(options.headers,undefined)
    assert.equal(options.redirect,'error')
    signal=options.signal
    if(mode==='slow')return new Promise((resolve,reject)=>{
      const watchdog=setTimeout(()=>resolve(new Response('late')),700)
      signal.addEventListener('abort',()=>{clearTimeout(watchdog);reject(signal.reason)},{once:true})
    })
    if(mode==='broken')return new Response(new ReadableStream({
      start(c){c.enqueue(new Uint8Array([1]));setTimeout(()=>c.error(Error('응답 중단')),40)}
    }))
    return new Response('ok')
  }
  try{
    assert.equal((await get(url+'?private=1')).status,404)
    assert.equal((await get(url,{method:'POST'})).status,404)
    assert.equal(calls,0)
    mode='slow'
    assert.equal((await get(url)).status,503)
    assert.ok(signal.aborted)
    mode='broken'
    await assert.rejects(async()=>await (await get(url)).text())
    mode='normal'
    assert.equal(await (await get(url,{headers:{Cookie:'placeholder'}})).text(),'ok')
    await new Promise(r=>setTimeout(r,200))
    assert.equal(signal.aborted,false)
  }finally{
    global.fetch=get
    server.closeAllConnections()
    server.close()
  }
})

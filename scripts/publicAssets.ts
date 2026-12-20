import type {ViteDevServer,PreviewServer} from 'vite'
import {Readable} from 'node:stream'
import {pipeline} from 'node:stream/promises'

// 로컬 개발 서버는 운영의 공개 정적 자료만 읽는다. 요청의 검색어·쿠키·인증 헤더를 전달하지 않는다.
export function publicAssets(server:ViteDevServer|PreviewServer){
  server.middlewares.use(async(req,res,next)=>{
    const p=req.url??''
    if(!/^\/(korea|chat-model)\//.test(p))return next()
    if(req.method!=='GET'||!/^\/(?:korea\/(?:index\.json|overview\.bin|terrain\/(?:index\.json|\d{3}-\d{3}\.bin)|buildings\/(?:index\.json|\d{4}-\d{3}\.bin))|chat-model\/qwen3-ac2d9771\/part-(?:0\d|1[0-8])\.bin)$/.test(p)){
      res.writeHead(404).end();return
    }
    try{
      const upstream=await fetch('https://geo-workbench-33r.pages.dev'+p,{redirect:'error',signal:AbortSignal.timeout(25000)})
      if(!upstream.ok||!upstream.body)throw Error()
      res.writeHead(200,{'Content-Type':p.endsWith('.json')?'application/json':'application/octet-stream',
        'X-Content-Type-Options':'nosniff','Cache-Control':'no-store'})
      await pipeline(Readable.fromWeb(upstream.body),res)
    }catch{
      if(!res.headersSent)res.writeHead(503).end()
      else res.destroy()
    }
  })
}

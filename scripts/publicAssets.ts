import type {ViteDevServer,PreviewServer} from 'vite'
import {once} from 'node:events'

// 로컬 개발 서버는 운영의 공개 정적 자료만 읽는다. 요청의 검색어·쿠키·인증 헤더를 전달하지 않는다.
export function publicAssets(server:ViteDevServer|PreviewServer,timeoutMs=25000){
  server.middlewares.use(async(req,res,next)=>{
    const p=req.url??''
    if(!/^\/(korea|chat-model)\//.test(p))return next()
    if(req.method!=='GET'||!/^\/(?:korea\/(?:index\.json|overview\.bin|terrain\/(?:index\.json|\d{3}-\d{3}\.bin)|buildings\/(?:index\.json|\d{4}-\d{3}\.bin))|chat-model\/qwen3-ac2d9771\/part-(?:0\d|1[0-8])\.bin)$/.test(p)){
      res.writeHead(404).end();return
    }
    const controller=new AbortController()
    const stop=()=>controller.abort()
    const timer=setTimeout(stop,timeoutMs)
    res.once('close',stop)
    res.once('error',stop)
    try{
      const upstream=await fetch('https://geo-workbench-33r.pages.dev'+p,{redirect:'error',signal:controller.signal})
      if(!upstream.ok||!upstream.body)throw Error()
      res.writeHead(200,{'Content-Type':p.endsWith('.json')?'application/json':'application/octet-stream',
        'X-Content-Type-Options':'nosniff','Cache-Control':'no-store'})
      // 변환 스트림이 응답 종료 뒤 늦은 오류를 내보내지 않도록 같은 요청 안에서 읽기와 쓰기를 마친다.
      const reader=upstream.body.getReader()
      let total=0
      try{
        for(;;){
          const {value,done}=await reader.read()
          controller.signal.throwIfAborted()
          if(done)break
          total+=value.byteLength
          if(total>24*1024*1024)throw Error()
          if(!res.write(value))await once(res,'drain',{signal:controller.signal})
        }
      }finally{reader.releaseLock()}
      res.end()
    }catch{
      stop()
      if(!res.headersSent&&!res.destroyed)res.writeHead(503).end()
      else if(!res.destroyed)res.destroy()
    }finally{
      clearTimeout(timer)
      res.off('close',stop)
      res.off('error',stop)
    }
  })
}

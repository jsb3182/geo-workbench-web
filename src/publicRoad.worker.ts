import {pathBetween} from './publicGraph'

let graph:Uint32Array|undefined
async function load(){
  const meta=await fetch('/roads/index.json',{cache:'no-cache'}).then(r=>r.json())
  if(!Number.isInteger(meta.parts)||meta.parts<1||meta.parts>12)throw Error()
  const pieces:Blob[]=[]
  for(let i=0;i<meta.parts;i++){
    self.postMessage({progress:'한국 도로망 준비 중 '+(i+1)+' / '+meta.parts+' ('+Math.ceil(meta.size/1048576)+' MB)'})
    const response=await fetch('/roads/'+i+'.bin?v='+meta.sha256,{signal:AbortSignal.timeout(60000)})
    if(!response.ok)throw Error()
    pieces.push(await response.blob())
  }
  const data=new Blob(pieces)
  const sha=new Uint8Array(await crypto.subtle.digest('SHA-256',await data.arrayBuffer()))
  if(Array.from(sha,n=>n.toString(16).padStart(2,'0')).join('')!==meta.sha256)throw Error()
  const raw=data.stream().pipeThrough(new DecompressionStream('gzip'))
  return new Uint32Array(await new Response(raw).arrayBuffer())
}
self.onmessage=async({data})=>{
  try{
    graph??=await load()
    self.postMessage({result:pathBetween(graph,data.a,data.b)})
  }catch(e){
    self.postMessage({error:graph?(e as Error).message:'도로망을 준비할 수 없습니다. 연결 상태와 브라우저 메모리를 확인하고 다시 시도하세요.'})
  }
}

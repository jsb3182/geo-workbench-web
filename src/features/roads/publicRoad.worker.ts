import {nearbySegments,prepareRoutes} from './publicGraph'

let graph:Uint32Array|undefined
let routes:ReturnType<typeof prepareRoutes>|undefined
// 출발지·도착지와 오류 위치는 워커 안에서만 사용한다. 도로망은 같은 출처의 고정 경로에서 받는다.
async function download(url:string,cache:RequestCache='default'){
  const response=await fetch(url,{mode:'same-origin',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',
    cache,signal:AbortSignal.timeout(60000)})
  if(!response.ok)throw Error()
  return response
}
async function load(id:number){
  const index=await download('/roads/index.json','no-cache')
  const meta=await index.json()
  if(!Number.isInteger(meta.parts)||meta.parts<1||meta.parts>12||!Number.isSafeInteger(meta.size)||meta.size<=0||
    typeof meta.sha256!=='string'||!/^[0-9a-f]{64}$/.test(meta.sha256))throw Error()
  const pieces:Blob[]=[]
  for(let i=0;i<meta.parts;i++){
    self.postMessage({id,progress:'한국 도로망 준비 중 '+(i+1)+' / '+meta.parts+' ('+Math.ceil(meta.size/1048576)+' MB)'})
    const response=await download('/roads/'+i+'.bin?v='+meta.sha256)
    pieces.push(await response.blob())
  }
  const data=new Blob(pieces)
  const sha=new Uint8Array(await crypto.subtle.digest('SHA-256',await data.arrayBuffer()))
  if(Array.from(sha,n=>n.toString(16).padStart(2,'0')).join('')!==meta.sha256)throw Error()
  const raw=data.stream().pipeThrough(new DecompressionStream('gzip'))
  return new Uint32Array(await new Response(raw).arrayBuffer())
}
self.onmessage=async({data})=>{
  const {id,a,targets}=data
  try{
    graph??=await load(id)
    const result='center' in data?nearbySegments(graph,data.center):(routes??=prepareRoutes(graph))(a,targets,data.fixedStart===true)
    self.postMessage({id,result})
  }catch(e){
    self.postMessage({id,error:graph&&e instanceof Error?e.message:'도로망을 준비할 수 없습니다. 연결 상태와 브라우저 메모리를 확인하고 다시 시도하세요.'})
  }
}

import type {XY} from '../../core/geo'
import {nearbyBounds,segmentLimit,type RoadOutcome,type RoadSegment} from './publicGraph'

const failure='도로망을 열지 못했습니다. 다시 시도하세요.'
const validPoint=(p:XY)=>Array.isArray(p)&&p.length===2&&Number.isFinite(p[0])&&Number.isFinite(p[1])

function validOutcome(value:RoadOutcome){
  if(!value||typeof value!=='object')return false
  if('error' in value)return typeof value.error==='string'&&value.error.length>0
  if(!Array.isArray(value.line)||value.line.length<2)return false
  for(const point of value.line)if(!validPoint(point))return false
  return Number.isFinite(value.meters)&&value.meters>0&&
    [value.startGap,value.endGap].every(n=>Number.isFinite(n)&&n>=0)
}

// 대화·장소 비교·오류 지도가 워커 하나를 공유한다. 완료된 요청의 취소가 다음 분석을 끊지 않도록 한다.
export function createRoadClient(){
  let worker:Worker|undefined,abortActive:(()=>void)|undefined
  let disposed=false,sequence=0

  function available(signal:AbortSignal){
    signal.throwIfAborted()
    if(disposed)throw new DOMException('도로 분석을 종료했습니다.','AbortError')
    if(abortActive)throw Error('다른 도로 분석이 진행 중입니다. 완료한 뒤 다시 시도하세요.')
  }

  async function paths(a:XY,targets:XY[],signal:AbortSignal,onProgress:(v:string)=>void,fixedStart=false):Promise<RoadOutcome[]>{
    available(signal)
    if(!validPoint(a)||!Array.isArray(targets)||targets.length<1||targets.length>9||![...targets].every(validPoint))
      throw Error('출발지 한 곳과 도착지 1~9곳을 확인하세요.')
    const count=targets.length
    return request<RoadOutcome>({...(fixedStart?{fixedStart}:{}),a:[a[0],a[1]],targets:targets.map(([x,y])=>[x,y])},signal,onProgress,
      values=>values.length===count&&[...values].every(validOutcome))
  }

  async function nearby(center:XY,signal:AbortSignal,onProgress:(v:string)=>void):Promise<RoadSegment[]>{
    available(signal)
    const {west,east,south,north}=nearbyBounds(center)
    const inside=(p:XY)=>validPoint(p)&&p[0]>=west-1e-10&&p[0]<=east+1e-10&&p[1]>=south-1e-10&&p[1]<=north+1e-10
    return request<RoadSegment>({center:[center[0],center[1]]},signal,onProgress,lines=>{
      if(lines.length>segmentLimit)return false
      for(const line of lines){
        if(!Array.isArray(line)||line.length!==2||!inside(line[0])||!inside(line[1]))return false
        if(line[0][0]===line[1][0]&&line[0][1]===line[1][1])return false
      }
      return true
    })
  }

  function request<T>(input:{a:XY,targets:XY[],fixedStart?:boolean}|{center:XY},signal:AbortSignal,onProgress:(v:string)=>void,
                      valid:(values:T[])=>boolean):Promise<T[]>{
    const id=++sequence
    let engine:Worker
    try{engine=worker??=new Worker(new URL('./publicRoad.worker.ts',import.meta.url),{type:'module'})}
    catch{throw Error(failure)}
    return new Promise<T[]>((resolve,reject)=>{
      function release(){
        abortActive=undefined
        signal.removeEventListener('abort',abort)
        engine.onmessage=engine.onerror=engine.onmessageerror=null
      }
      function fail(reason:unknown){
        if(abortActive!==abort)return
        release()
        engine.terminate()
        worker=undefined
        reject(reason)
      }
      function abort(){
        fail(signal.reason??new DOMException('도로 분석을 취소했습니다.','AbortError'))
      }
      const broken=()=>fail(Error(failure))
      abortActive=abort
      signal.addEventListener('abort',abort,{once:true})
      engine.onerror=engine.onmessageerror=broken
      engine.onmessage=({data})=>{
        if(abortActive!==abort)return
        if(!Number.isSafeInteger(data?.id))return broken()
        if(data.id!==id)return
        if(typeof data.progress==='string'){
          try{onProgress(data.progress)}catch{broken()}
          return
        }
        if(typeof data.error==='string')return fail(Error(data.error))
        if(!Array.isArray(data.result)||!valid(data.result))return broken()
        release()
        resolve(data.result)
      }
      // Vue 반응형 객체나 장소 속성이 따라가지 않도록 좌표 두 값만 복사한다.
      try{engine.postMessage({id,...input})}
      catch{broken()}
    })
  }

  function dispose(){
    disposed=true
    abortActive?.()
    worker?.terminate()
    worker=undefined
  }
  return {paths,nearby,dispose}
}

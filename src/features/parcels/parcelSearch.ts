import {shallowReactive} from 'vue'
import type {Feature} from 'geojson'

export function lotLabel(id:string){
  const sub=Number(id.slice(15))
  return (id[10]==='2'?'산':'')+Number(id.slice(11,15))+(sub?'-'+sub:'')
}

// 결과가 없는 지번은 null로 기록한다. 응답을 확인하지 못한 지번은 목록에 넣지 않는다.
export function createSearch(ids:string[],rows:Feature[]=[]){
  const results=shallowReactive(new Map<string,Feature|null>())
  for(const row of rows)results.set(row.properties!.pnu,row)
  const drafts=shallowReactive(new Map<string,string>())
  return shallowReactive({ids,results,drafts,corrected:new Set<string>(),missing:0,reason:'',current:'',started:rows.length>0,
    controller:undefined as AbortController|undefined})
}
export type ParcelSearch=ReturnType<typeof createSearch>
type Reader=(id:string,signal:AbortSignal)=>Promise<Feature|null>

export function orderedRows(job:ParcelSearch){
  const rows:Feature[]=[]
  for(const id of job.ids){
    const row=job.results.get(id)
    if(row)rows.push(row)
  }
  return rows
}

function verify(id:string,row:Feature){
  const props=row?.properties
  if((props?.pnu??props?.PNU)!==id||props?.PNU!==undefined&&props.PNU!==id)
    throw Error('지번과 조회된 경계가 일치하지 않습니다.')
  const g=row.geometry
  const polygons=g?.type==='Polygon'?[g.coordinates]:g?.type==='MultiPolygon'?g.coordinates:[]
  if(row.type!=='Feature'||!Array.isArray(polygons)||!polygons.length||
    !polygons.every(p=>Array.isArray(p)&&p.length&&p.every(ring=>{
      if(!Array.isArray(ring)||ring.length<4||!ring.every(p=>Array.isArray(p)&&
        Number.isFinite(p[0])&&Number.isFinite(p[1])&&Math.abs(p[0])<=180&&Math.abs(p[1])<=90))return false
      const [x,y]=ring[0],end=ring[ring.length-1]
      if(end[0]!==x||end[1]!==y)return false
      return ring.some(([a,b],i)=>i>0&&(a-x)*(ring[i-1][1]-y)!==(b-y)*(ring[i-1][0]-x))
    })))throw Error('필지 경계의 면 도형을 확인할 수 없습니다.')
  return {...row,properties:{...props,pnu:id}}
}

// 국내 서버의 웹 프로필은 요청 단위로 한도를 계산하므로 기존 일괄 요청을 유지한다.
export function batchReader(load:(ids:string[],signal:AbortSignal)=>Promise<Feature[]>,ids:string[]):Reader{
  const byId=new Map<string,Feature>()
  const requested=new Set(ids)
  let loaded=false
  return async(id,signal)=>{
    if(!loaded){
      const rows=await load(ids,signal)
      if(!Array.isArray(rows))throw Error('필지 응답을 확인할 수 없습니다.')
      for(const row of rows){
        const key=row?.properties?.pnu??row?.properties?.PNU
        if(!requested.has(key))throw Error('지번과 조회된 경계가 일치하지 않습니다.')
        if(byId.has(key))throw Error('같은 지번에 여러 경계가 있습니다.')
        byId.set(key,row)
      }
      loaded=true
    }
    return byId.get(id)??null
  }
}

export function stopSearch(job?:ParcelSearch){
  if(!job?.controller)return
  job.controller.abort()
  job.controller=undefined
  job.reason='조회를 중단했습니다.'
  job.current=''
}

// 수정분 조회는 이번에 바꾼 지번 중 응답을 확인하지 못한 번호만 보낸다.
export function requestIds(job:ParcelSearch,correctionsOnly=false){
  if(correctionsOnly)return [...job.corrected].filter(id=>!job.results.has(id))
  if(job.results.size===job.ids.length)return job.ids.filter(id=>job.results.get(id)===null)
  return job.ids.filter(id=>!job.results.has(id))
}

export async function collectParcels(job:ParcelSearch,reader:Reader,throttle=false,ids=requestIds(job)){
  if(job.controller||!ids.length)return
  const controller=new AbortController()
  const {signal}=controller
  job.controller=controller
  job.started=true
  job.reason=''
  // 미완료가 없을 때만 사용자가 요청한 '경계 없음' 재확인을 시작한다.
  if(job.results.size===job.ids.length){
    for(const id of ids)if(job.results.get(id)===null){
      job.results.delete(id)
      job.missing--
    }
  }
  try{
    let sent=false
    for(const id of ids){
      if(job.results.has(id))continue
      if(sent&&throttle)await new Promise(resolve=>setTimeout(resolve,200))
      if(signal.aborted)return
      job.current=id
      sent=true
      const row=await reader(id,signal)
      if(signal.aborted)return
      job.results.set(id,row===null?null:verify(id,row))
      if(row===null)job.missing++
    }
  }catch(error){
    if(!signal.aborted)job.reason=error instanceof Error?error.message:'필지 조회를 마치지 못했습니다.'
  }finally{
    if(job.controller===controller){
      job.controller=undefined
      job.current=''
    }
  }
}

import {zones} from './trafficZones'

export type Stamp={at:number,previous?:boolean}
export type Prediction=Stamp&{date:string,hour:string,main:number|null,detour:number|null}

const periods={map:6,flow:24,forecast:144}
export function batchDelay(at:number,kind:keyof typeof periods,now=Date.now()){
  const hours=Math.floor((now-at)/3600000)
  if(!at||hours<periods[kind])return ''
  return '갱신 지연 · '+(hours>=24?Math.floor(hours/24)+'일':hours+'시간')+' 전 수집'
}

export function batchTime(at:number){
  return new Date(at+9*3600000).toISOString().slice(0,16).replace('T',' ')
}

const validTime=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0&&v<=Date.now()+300000
const validSpeed=(v:unknown)=>v===null||typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=250

// 공개 권역과 고정 구간만 허용한다. 검색어·주소·개인 키 등은 요청이나 보관 대상이 아니다.
function publicPath(path:string){
  if(path.startsWith('/traffic?zone='))return Object.hasOwn(zones,path.slice('/traffic?zone='.length))
  if(path==='/map-layers?layer=event')return true
  const tile=path.match(/^\/map-layers\?layer=(safe|camera)&tile=(0|[1-9]\d{0,2})$/)
  if(tile)return Number(tile[2])<221
  return /^\/map-layers\?layer=forecast&section=[1-9]\d{0,3}$/.test(path)
}

type Saved={at:number,checked?:{body:string,etag:string}}
type Session={saved:Map<string,Saved>,pending:Map<string,Promise<Stamp>>}
const sessions=new WeakMap<typeof fetch,Session>()

async function revalidate(path:string,http:typeof fetch,saved:Session['saved']):Promise<Stamp>{
  const last=saved.get(path),prior=last?.checked
  // 검증 실패 시 식별자를 폐기한다. 이전 자료 표시 여부는 화면에서 명시적으로 처리한다.
  if(last)saved.set(path,{at:last.at})
  const headers=new Headers({'X-Map-Client':'geo-workbench'})
  if(prior)headers.set('If-None-Match',prior.etag)
  const response=await http(path,{headers,referrerPolicy:'origin',mode:'same-origin',
    credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(12000)})
  const etag=response.headers.get('etag')
  let body:string
  if(response.status===304){
    if(!prior||etag!==prior.etag)throw Error('교통 수집본의 변경 여부를 확인할 수 없습니다.')
    body=prior.body
  }else{
    if(response.status!==200||!/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type')??''))
      throw Error('교통 수집본을 읽지 못했습니다.')
    body=await response.text()
  }
  const data=JSON.parse(body)
  if(data?.previous!==undefined&&typeof data.previous!=='boolean')throw Error('교통 수집 상태 오류')
  if(!validTime(data?.at)||last&&data.at<last.at)throw Error('교통 수집 시각을 확인할 수 없습니다.')
  if(path.startsWith('/map-layers?layer=forecast&')){
    if(!/^\d{8}$/.test(data.date)||!/^(?:[01]\d|2[0-3])$/.test(data.hour)||!validSpeed(data.main)||!validSpeed(data.detour))
      throw Error('예측 자료 형식 오류')
  }else{
    if(!Array.isArray(data.items))throw Error('교통 목록 형식 오류')
    if(path.startsWith('/traffic?')){
      if(!Number.isInteger(data.count)||data.count<data.items.length||data.items.length>8)throw Error('교통 건수 오류')
    }else{
      for(const p of data.items){
        if(!p?.id||!Number.isFinite(p.x)||!Number.isFinite(p.y)||!p.name)throw Error('교통 지점 오류')
        if(p.url&&!/^https:\/\/cctvsec\.ktict\.co\.kr\//.test(p.url))throw Error('영상 주소 오류')
      }
    }
  }
  // 화면에 반환하는 객체와 분리해 검증된 원문만 탭 메모리에 최대 16건, 각 65,536자까지 둔다.
  const entry:Saved={at:data.at}
  if(etag&&/^(?:W\/)?"[A-Za-z0-9._:-]{1,128}"$/.test(etag)&&body.length<=65536){
    entry.checked={body,etag}
  }
  saved.delete(path)
  if(saved.size>=16)saved.delete(saved.keys().next().value!)
  saved.set(path,entry)
  return data
}

export async function readSnapshot<T extends Stamp>(path:string,http:typeof fetch=fetch):Promise<T>{
  if(!publicPath(path))throw Error('허용되지 않은 교통 조회입니다.')
  let session=sessions.get(http)
  if(!session){
    session={saved:new Map(),pending:new Map()}
    sessions.set(http,session)
  }
  const {pending,saved}=session
  const current=pending.get(path)
  if(current)return structuredClone(await current) as T
  const call=revalidate(path,http,saved)
  pending.set(path,call)
  try{return await call as T}
  finally{pending.delete(path)}
}

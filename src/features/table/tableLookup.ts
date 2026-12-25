import type {Feature} from 'geojson'
import {feature} from '../../core/geo'
import {IncompleteData,VWorldPause,addressLookup,AddressNotFound,dataLookup,publicRemaining} from '../../api/vworld'
import {lotId,normalize,pnuPattern,type Result,type Row} from './tableJoin'

export type Action='points'|'online'|'join'
type Resolved=Pick<Result,'feature'|'method'|'status'|'reason'>
export type LookupCache=Map<string,Resolved>
export class BatchPause extends Error{}
const personalLimit=1000
type Config={token:string,real:boolean,kind:string,shared:boolean,current:()=>boolean,local:(address:string)=>Promise<{lon:number,lat:number}>}
export function parcelId(value:string,district:string,point?:Feature){
  const known=point?.properties?.pnu
  return pnuPattern.test(value)?value:lotId(value,district)||(typeof known==='string'&&pnuPattern.test(known)?known:'')
}
const fail=(reason:string):Resolved=>({status:'실패',reason})
const missing=(reason:string):Resolved=>({status:'미일치',reason})

function beforeRequest(config:Config){
  if(!config.current())throw new BatchPause('조회가 중단되었습니다.')
  if(config.shared&&!publicRemaining.value)throw new BatchPause('이 탭의 공용 키 일괄 조회 한도에 도달했습니다.')
}
async function resolve(config:Config,action:'points'|'online',key:string):Promise<Resolved>{
  try{
    if(action==='online'){
      const hits=await dataLookup(config.token,'LP_PA_CBND_BUBUN',{attrFilter:'pnu:=:'+key},2,()=>beforeRequest(config))
      if(!hits.length)return missing('브이월드에 일치하는 필지가 없습니다.')
      if(hits.some(f=>(f.properties?.pnu??f.properties?.PNU)!==key))return fail('조회한 필지 번호가 다릅니다.')
      if(hits.length>1)return {status:'중복',reason:'필지가 여러 개입니다. 경계를 확인하세요.'}
      return {status:'성공',method:'브이월드 PNU',reason:'',feature:feature(hits[0].geometry,{pnu:key})}
    }
    if(config.real)beforeRequest(config)
    const p=config.real?await addressLookup(config.token,config.kind,key):
      await config.local(key)
    if(!Number.isFinite(p.lon)||!Number.isFinite(p.lat))return fail('좌표를 확인할 수 없습니다.')
    return {status:'성공',method:config.real?'브이월드 주소':'주소 조회',reason:'',feature:feature({type:'Point',coordinates:[p.lon,p.lat]},p)}
  }catch(e){
    if(e instanceof IncompleteData)return fail(e.message)
    if(e instanceof VWorldPause)throw new BatchPause(e.message)
    if(e instanceof BatchPause)throw e
    return e instanceof AddressNotFound||!config.real?missing('주소를 찾지 못했습니다.'):
      fail('조회 실패 · 주소 유형과 인증 상태를 확인하세요.')
  }
}

// 중단하고 이어서 실행하는 동안 같은 작업의 완료된 조회만 재사용한다.
export function lookup(config:Config,cache:LookupCache=new Map()){
  let requested=0
  return async(action:'points'|'online',row:Row,value:string,query:string,id:string):Promise<Result>=>{
    const key=action==='online'?id:normalize(query)
    const result=(answer:Resolved):Result=>({row,query,...answer})
    if(!value||query.length>300||/^[=+@-]/.test(value)||/[\u0000-\u001f]/.test(query))
      return result(fail('조회할 단일 주소 또는 PNU를 확인하세요.'))
    if(action==='online'&&!pnuPattern.test(key))return result(fail('19자리 PNU가 없습니다. 지번과 법정동 코드 또는 주소 조회 결과를 확인하세요.'))
    if(action==='points'&&config.real&&(!/[가-힣]/.test(value)||!/[0-9]/.test(value)||/^[=+@-]/.test(key)))
      return result(fail('한글과 번호가 있는 주소만 조회합니다.'))
    const saved=cache.get(key)
    if(saved)return result(saved)
    if(config.real){
      if(!config.shared&&requested>=personalLimit)throw new BatchPause('개인 키로 이번에 1,000개를 조회했습니다.')
      if(requested&&(!config.shared||publicRemaining.value))await new Promise(done=>setTimeout(done,200))
      requested++
    }
    const answer=await resolve(config,action,key)
    if(!config.current())throw new BatchPause('조회가 중단되었습니다.')
    cache.set(key,answer)
    return result(answer)
  }
}

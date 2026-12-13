export type Stamp={at:number,previous?:boolean}
export type Prediction=Stamp&{date:string,hour:string,main:number|null,detour:number|null}

export function batchTime(at:number){
  return new Date(at+9*3600000).toISOString().slice(0,16).replace('T',' ')
}

const validTime=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0&&v<=Date.now()+300000
const validSpeed=(v:unknown)=>v===null||typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=250

// 모든 교통 화면은 같은 출처의 저장된 자료만 사용한다.
export async function readSnapshot<T extends Stamp>(path:string,http:typeof fetch=fetch):Promise<T>{
  const response=await http(path,{headers:{'X-Map-Client':'geo-workbench'},referrerPolicy:'origin',
    credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(12000)})
  if(!response.ok||!response.headers.get('content-type')?.includes('application/json'))throw Error('교통 수집본을 읽지 못했습니다.')
  const data=await response.json()
  if(!validTime(data?.at))throw Error('교통 수집 시각을 확인할 수 없습니다.')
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
  return data as T
}

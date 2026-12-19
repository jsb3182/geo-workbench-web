import {parseParcels} from './parcels'
import {createSearch,lotLabel,type ParcelSearch} from './parcelSearch'

// 한 칸은 같은 법정동의 지번 하나에만 대응한다. 범위·생략·다른 주소는 허용하지 않는다.
function replacement(id:string,value:string){
  const text=value.trim()
  if(!/^(?:산 *)?\d{1,4}(?: *- *\d{1,4})?(?:번지)?$/.test(text))return
  try{return parseParcels(id.slice(0,10),text)[0]}catch{return}
}

export function reviewCorrections(job:ParcelSearch){
  const changes=new Map<string,string>()
  const used=new Set(job.ids)
  for(const id of job.drafts.keys()){
    if(!used.has(id)||job.results.get(id))
      return {changes,error:'수정할 수 없는 지번입니다. 조회 상태를 확인하세요.'}
  }
  // 편집 순서와 관계없이 원래 목록 순서로 대조한다.
  for(const id of job.ids){
    const value=job.drafts.get(id)
    if(!value)continue
    const next=replacement(id,value)
    if(!next)return {changes,error:lotLabel(id)+'의 새 지번을 하나만 입력하세요. 예) 12-3, 산7'}
    if(id===next)continue
    if(used.has(next))return {changes,error:lotLabel(id)+'의 새 지번 '+lotLabel(next)+'이 다른 지번과 겹칩니다.'}
    changes.set(id,next)
    used.add(next)
  }
  return {changes,error:''}
}

export function correctSearch(job:ParcelSearch){
  if(job.controller)throw Error('조회를 중단한 뒤 수정하세요.')
  const {changes,error}=reviewCorrections(job)
  if(error||!changes.size)throw Error(error||'바뀐 지번이 없습니다.')
  const next=createSearch(job.ids.map(id=>changes.get(id)??id))
  next.started=true
  next.corrected=new Set(changes.values())
  for(const [id,row] of job.results){
    if(changes.has(id))continue
    next.results.set(id,row)
    if(row===null)next.missing++
  }
  return next
}

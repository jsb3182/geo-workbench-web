import type {ParcelTrack} from './parcelHistory'

export type HistoryState='지속'|'재발'|'신규'|'해결'|'확인 필요'
export const historyStates:HistoryState[]=['지속','재발','신규','해결','확인 필요']
export const maxRevisions=20,maxHistoryItems=100000

export const emptyCounts=()=>({지속:0,재발:0,신규:0,해결:0,'확인 필요':0})

// 화면과 엑셀에서 같은 회차 기준을 사용한다. 원본 속성이나 엑셀 셀은 만들지 않는다.
export function selectionSummary(tracks:Iterable<ParcelTrack>,rounds:number){
  if(!Number.isInteger(rounds)||rounds<1||rounds>maxRevisions)
    throw Error('선택 이력의 회차를 확인하세요.')
  const summary=Array.from({length:rounds},(_,i)=>({round:i+1,groups:0,total:0,tally:emptyCounts()}))
  let size=0
  for(const {events,row,face} of tracks){
    if(!events.length)throw Error('선택 이력이 비어 있습니다.')
    size+=events.length
    if(size>maxHistoryItems)throw Error('선택 이력의 항목 수를 확인하세요.')
    let previous=0
    for(const {round,item} of events){
      if(!Number.isInteger(round)||round<1||round>rounds||round<previous||row!==item.row||
          (face!==undefined&&(row===undefined||face!==item.face)))
        throw Error('선택 이력의 회차와 필지 연결을 확인하세요.')
      if(!historyStates.includes(item.state)||!Number.isSafeInteger(item.count)||item.count<1)
        throw Error('선택 이력의 변화 유형과 건수를 확인하세요.')
      const bucket=summary[round-1]
      // 한 필지의 여러 오류는 한 항목으로 묶고, 반복 건수는 모두 합산한다.
      if(previous!==round)bucket.groups++
      previous=round
      bucket.tally[item.state]+=item.count
      bucket.total+=item.count
      if(!Number.isSafeInteger(bucket.total))throw Error('선택 이력의 건수를 확인하세요.')
    }
  }
  if(!size)throw Error('선택 이력이 비어 있습니다.')
  return summary
}

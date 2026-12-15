import type {ParcelTrack} from './parcelHistory'

// 원본 행이 없는 오류까지 구분하기 위해 현재 이력의 항목 자체로 선택한다.
export type HistorySelection={
  picked:ReadonlySet<ParcelTrack>
  batch:ReadonlySet<ParcelTrack>
}

export function emptySelection():HistorySelection{
  return {picked:new Set(),batch:new Set()}
}

export function countNew({picked}:HistorySelection,matches:ParcelTrack[]){
  if(!picked.size)return matches.length
  let count=0
  for(const track of matches)if(!picked.has(track))count++
  return count
}

export function selectMatches(current:HistorySelection,matches:ParcelTrack[]):HistorySelection{
  const batch=new Set<ParcelTrack>()
  for(const track of matches)if(!current.picked.has(track))batch.add(track)
  if(!batch.size)return current
  const picked=new Set(current.picked)
  for(const track of batch)picked.add(track)
  return {picked,batch}
}

export function changePicked(current:HistorySelection,items:Iterable<ParcelTrack>,remove:boolean):HistorySelection{
  const picked=new Set(current.picked)
  if(!remove){
    for(const track of items)picked.add(track)
    return {picked,batch:current.batch}
  }
  // 해제한 뒤 직접 다시 고른 항목은 나중에 일괄 선택을 취소해도 남긴다.
  const batch=new Set(current.batch)
  for(const track of items){
    picked.delete(track)
    batch.delete(track)
  }
  return {picked,batch}
}

export function undoSelection(current:HistorySelection):HistorySelection{
  return current.batch.size?changePicked(current,current.batch,true):current
}

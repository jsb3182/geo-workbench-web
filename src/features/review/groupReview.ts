import {shallowReactive} from 'vue'
import type {Change,GroupChanges,ReviewedChange,ReviewStatus} from './groupChanges'

// 한 번의 비교에서 나온 객체로 구분해야 같은 행에 반복된 오류도 따로 검토할 수 있다.
export function createReview(result:GroupChanges){
  const selected=shallowReactive(new Set<Change>())
  const marks=shallowReactive(new Map<Change,ReviewStatus>())
  function status(issue:Change):ReviewStatus{return marks.get(issue)??'미검토'}
  function togglePage(items:Change[]){
    const targets=items.filter(i=>i.state!=='해결')
    const remove=targets.every(i=>selected.has(i))
    for(const i of targets){
      if(remove)selected.delete(i)
      else selected.add(i)
    }
  }
  function setStatus(value:ReviewStatus,items:Iterable<Change>=selected){
    for(const i of items){
      if(value==='미검토')marks.delete(i)
      else marks.set(i,value)
    }
  }
  // 선택 순서와 상관없이 대조 순서를 보존하고 작업자에는 일반 객체만 보낸다.
  function rows(missingOnly=false):ReviewedChange[]{
    return result.changes.filter(i=>selected.has(i)&&i.state!=='해결'&&(!missingOnly||i.face===undefined))
      .map(i=>({...i,review:status(i)}))
  }
  function parcels(){
    const faces=new Set<number>()
    let missing=0
    for(const item of selected){
      if(item.face===undefined)missing++
      else faces.add(item.face)
    }
    return {unique:faces.size,linked:selected.size-missing,missing}
  }
  return {selected,status,togglePage,setStatus,rows,parcels}
}

export type IssueReview=ReturnType<typeof createReview>

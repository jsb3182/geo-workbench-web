import {shallowRef} from 'vue'
import type {PlaceResult} from '../../api/vworld'

export type PlaceChoice=(rows:PlaceResult[],query:string,purpose:string,signal:AbortSignal)=>Promise<PlaceResult>
type Prompt={
  rows:PlaceResult[],query:string,purpose:string,
  choose:(row:PlaceResult)=>void,cancel:()=>void
}

// 후보 지도는 기존 검색·분석 레이어와 독립적으로 열고, 확정할 때만 한 곳을 호출자에게 반환한다.
export function usePlaceChoice(){
  const choice=shallowRef<Prompt>()
  const pickPlace:PlaceChoice=async(rows,query,purpose,signal)=>{
    signal.throwIfAborted()
    if(rows.length===1)return rows[0]
    choice.value?.cancel()
    return new Promise<PlaceResult>((resolve,reject)=>{
      function finish(row?:PlaceResult){
        if(choice.value?.cancel!==cancel)return
        signal.removeEventListener('abort',cancel)
        choice.value=undefined
        if(row&&rows.includes(row)&&!signal.aborted)resolve(row)
        else reject(new DOMException('장소 선택을 취소했습니다.','AbortError'))
      }
      const cancel=()=>finish()
      choice.value={rows,query,purpose,choose:finish,cancel}
      signal.addEventListener('abort',cancel,{once:true})
    })
  }
  return {choice,pickPlace}
}

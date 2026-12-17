import {shallowRef} from 'vue'
import type {PlacePage,PlaceResult} from '../../api/vworld'

export type PlaceSelection={row:PlaceResult,rows:PlaceResult[]}
export type PlaceChoice=(first:PlacePage,query:string,purpose:string,signal:AbortSignal)=>Promise<PlaceSelection>
type Prompt={
  first:PlacePage,query:string,purpose:string,
  choose:(selection:PlaceSelection)=>void,cancel:()=>void
}

// 전체 후보가 한 곳일 때만 바로 확정한다. 단건 조회의 바로가기에도 확정한 페이지를 돌려준다.
export function usePlaceChoice(){
  const choice=shallowRef<Prompt>()
  const pickPlace:PlaceChoice=async(first,query,purpose,signal)=>{
    signal.throwIfAborted()
    choice.value?.cancel()
    const {rows}=first
    if(first.pages===1&&rows.length===1)return {row:rows[0],rows}
    return new Promise<PlaceSelection>((resolve,reject)=>{
      function finish(selection?:PlaceSelection){
        if(choice.value?.cancel!==cancel)return
        signal.removeEventListener('abort',cancel)
        choice.value=undefined
        if(selection&&selection.rows.includes(selection.row)&&!signal.aborted)resolve(selection)
        else reject(new DOMException('장소 선택을 취소했습니다.','AbortError'))
      }
      const cancel=()=>finish()
      choice.value={first,query,purpose,choose:finish,cancel}
      signal.addEventListener('abort',cancel,{once:true})
    })
  }
  return {choice,pickPlace}
}

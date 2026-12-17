import {shallowRef} from 'vue'
import type {DistanceReport} from './distanceReader'
import type {PlacePage,PlaceResult} from '../../api/vworld'

export type PlaceTrip={points:[PlaceResult,PlaceResult],rows:PlaceResult[]}
export type PlaceSelection={row:PlaceResult,rows:PlaceResult[],term:string}|PlaceTrip
type Mode='single'|'optional'|'compare'
export type PlaceChoice=(first:PlacePage,query:string,purpose:string,signal:AbortSignal,mode?:Mode,initial?:DistanceReport)=>Promise<PlaceSelection>
type Prompt={
  first:PlacePage,query:string,purpose:string,allowTrip:boolean,initial?:DistanceReport,
  choose:(selection:PlaceSelection)=>void,cancel:()=>void
}

function valid(selection:PlaceSelection,allowTrip:boolean){
  if('row' in selection)return selection.rows.includes(selection.row)
  const [a,b]=selection.points
  return allowTrip&&selection.points.every(p=>selection.rows.includes(p)&&
    p.lon>=124&&p.lon<=132.5&&p.lat>=32&&p.lat<=40)&&(a.lon!==b.lon||a.lat!==b.lat)
}

// 명시적으로 비교를 시작하면 결과가 하나라도 창을 열어 다른 검색어로 이어갈 수 있게 한다.
export function usePlaceChoice(){
  const choice=shallowRef<Prompt>()
  const pickPlace:PlaceChoice=async(first,query,purpose,signal,mode='single',initial?:DistanceReport)=>{
    signal.throwIfAborted()
    choice.value?.cancel()
    const {rows}=first
    const allowTrip=mode!=='single'
    if(mode!=='compare'&&first.pages===1&&rows.length===1)return {row:rows[0],rows,term:query}
    return new Promise<PlaceSelection>((resolve,reject)=>{
      function finish(selection?:PlaceSelection){
        if(choice.value?.cancel!==cancel)return
        signal.removeEventListener('abort',cancel)
        choice.value=undefined
        if(selection&&!signal.aborted&&valid(selection,allowTrip))resolve(selection)
        else reject(new DOMException('장소 선택을 취소했습니다.','AbortError'))
      }
      const cancel=()=>finish()
      choice.value={first,query,purpose,allowTrip,initial,choose:finish,cancel}
      signal.addEventListener('abort',cancel,{once:true})
    })
  }
  return {choice,pickPlace}
}

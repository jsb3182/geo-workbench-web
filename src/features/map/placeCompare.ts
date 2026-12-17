import {computed,shallowRef} from 'vue'
import type {PlaceResult} from '../../api/vworld'

export const compareLimit=10
const normalize=(name:string)=>name.replace(/\s+/g,'').toLowerCase()
const samePoint=(a:PlaceResult,b:PlaceResult)=>a.lon===b.lon&&a.lat===b.lat

// 비교창 안에서만 선택을 유지한다. 다른 쪽에서 다시 찾은 장소도 먼저 담은 원본을 참조한다.
export function usePlaceCompare(){
  const rows=shallowRef<PlaceResult[]>([])
  const start=shallowRef<PlaceResult>(),end=shallowRef<PlaceResult>()
  const pair=computed<[PlaceResult,PlaceResult]|undefined>(()=>{
    const a=start.value,b=end.value
    if(a&&b&&!samePoint(a,b))return [a,b]
  })

  function indexOf(row:PlaceResult){
    const name=normalize(row.address)
    return rows.value.findIndex(item=>samePoint(item,row)&&normalize(item.address)===name)
  }
  function add(row:PlaceResult){
    if(rows.value.length<compareLimit&&indexOf(row)<0)rows.value=[...rows.value,row]
  }
  function remove(row:PlaceResult){
    const item=rows.value[indexOf(row)]
    if(!item)return
    if(start.value===item)start.value=undefined
    if(end.value===item)end.value=undefined
    rows.value=rows.value.filter(value=>value!==item)
  }
  function assign(role:'start'|'end',row:PlaceResult){
    const item=rows.value[indexOf(row)]
    const other=role==='start'?end.value:start.value
    if(!item||(other&&samePoint(item,other)))return
    if(role==='start')start.value=item
    else end.value=item
  }
  function swap(){
    const points=pair.value
    if(!points)return
    start.value=points[1]
    end.value=points[0]
  }
  function clear(){
    start.value=undefined
    end.value=undefined
    rows.value=[]
  }
  return {rows,start,end,indexOf,add,remove,assign,swap,clear,pair}
}

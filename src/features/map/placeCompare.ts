import {computed,shallowRef,watch} from 'vue'
import {xy} from '../../core/geo'
import type {DistanceReport} from './distanceReader'
import type {PlaceResult} from '../../api/vworld'

export const compareLimit=10
const normalize=(name:string)=>name.replace(/\s+/g,'').toLowerCase()
const samePoint=(a:PlaceResult,b:PlaceResult)=>a.lon===b.lon&&a.lat===b.lat

// 비교창 안에서만 선택을 유지한다. 다른 쪽에서 다시 찾은 장소도 먼저 담은 원본을 참조한다.
export function usePlaceCompare(){
  const rows=shallowRef<PlaceResult[]>([])
  const start=shallowRef<PlaceResult>(),end=shallowRef<PlaceResult>()
  const baseline=shallowRef<DistanceReport>()
  // 도착지 선택은 비교 대상 전체를 바꾸지 않는다. 목록과 출발지가 달라지면 저장 기준을 버린다.
  watch([rows,start],()=>{baseline.value=undefined},{flush:'sync'})
  function restore(report:DistanceReport){
    const places=[report.start,...report.rows].sort((a,b)=>a.number-b.number)
    if(report.issues.length||!report.coordinates||places.length<2||places.length>compareLimit||
        places.length!==report.expected+1)throw Error('좌표가 있고 검수를 통과한 거리표를 선택하세요.')
    const next=places.map(({name,address,point,number},i)=>{
      if(number!==i+1||!name||!point||point.length!==2||!point.every(Number.isFinite)||
        point[0]<124||point[0]>132.5||point[1]<32||point[1]>40)throw Error('거리표의 장소와 좌표를 확인하세요.')
      const [lon,lat]=point
      const [x,y]=xy(point,4326,5186)
      return {lon,lat,x,y,address:name,road:address||undefined,parcel:undefined,source:'거리표 엑셀'}
    })
    // 모든 지점의 변환을 마친 다음 기존 목록을 교체한다.
    rows.value=next
    start.value=next[report.start.number-1]
    end.value=undefined
    baseline.value=report
  }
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
  return {rows,start,end,indexOf,add,remove,assign,swap,clear,pair,restore,baseline}
}

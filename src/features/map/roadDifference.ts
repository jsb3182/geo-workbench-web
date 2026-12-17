import type {DistanceReport} from './distanceReader'
import type {RoadOutcome} from '../roads/publicGraph'

type SavedRoad=Pick<DistanceReport['rows'][number],'number'|'road'|'status'>
const format=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:1})
export const roadMeters=(n:number)=>format.format(n)+' m'

// 저장 시트의 정렬 순서와 재계산 응답 순서가 달라도 지도 번호는 같다.
export function roadDifference(rows:SavedRoad[]|undefined,number:number,result:RoadOutcome|undefined,loading=false){
  const row=rows?.find(r=>r.number===number)
  if(!row)return
  const uncomputed=row.status==='중단'||row.status==='계산 불가'
  const saved='저장 '+(row.road!==undefined?roadMeters(row.road):uncomputed?row.status:'미연결')
  if(loading)return {saved,change:'비교 대기'}
  if(!result||uncomputed)return {saved,change:'미비교'}
  if('error' in result)return {saved,change:row.road===undefined?'미연결 유지':'연결 → 미연결'}
  if(row.road===undefined)return {saved,change:'미연결 → 연결'}
  const delta=Number((result.meters-row.road).toFixed(1))
  return {saved,change:delta===0?'동일':(delta>0?'+':'−')+roadMeters(Math.abs(delta))}
}

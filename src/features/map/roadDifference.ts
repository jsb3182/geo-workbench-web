import type {DistanceReport} from './distanceReader'
import type {RoadOutcome} from '../roads/publicGraph'

type SavedRoad=Pick<DistanceReport['rows'][number],'number'|'road'|'status'>
const format=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:1})
export const roadMeters=(n:number)=>format.format(n)+' m'

export const changeFilters=['전체','증가','감소','동일','연결 → 미연결','미연결 → 연결','미연결 유지','미비교'] as const
export type ChangeFilter=typeof changeFilters[number]
type Change={kind:Exclude<ChangeFilter,'전체'>,delta?:number}
export const unavailable=(status:string)=>status==='중단'||status==='계산 불가'

// 계산 실패와 실제 미연결은 다르다. 양쪽 모두 도로로 연결된 경우에만 증감값을 만든다.
export function compareRoad(saved:Omit<SavedRoad,'number'>,current:number|undefined,failed:boolean):Change{
  if(failed||unavailable(saved.status))return {kind:'미비교'}
  if(current===undefined)return {kind:saved.road===undefined?'미연결 유지':'연결 → 미연결'}
  if(saved.road===undefined)return {kind:'미연결 → 연결'}
  // 두 거리의 표시값을 0.1m 단위 정수로 맞춘 후 뺀다.
  const delta=(Math.round(current*10)-Math.round(saved.road*10))/10
  return {kind:delta===0?'동일':delta>0?'증가':'감소',delta}
}

// 저장 시트의 정렬 순서와 재계산 응답 순서가 달라도 지도 번호는 같다.
export function roadDifference(rows:SavedRoad[]|undefined,number:number,result:RoadOutcome|undefined,loading=false){
  const row=rows?.find(r=>r.number===number)
  if(!row)return
  const saved='저장 '+(row.road!==undefined?roadMeters(row.road):unavailable(row.status)?row.status:'미연결')
  if(loading)return {saved,change:'비교 대기',kind:undefined}
  const info=compareRoad(row,result&&'meters' in result?result.meters:undefined,!result)
  const change=info.delta?(info.delta>0?'+':'−')+roadMeters(Math.abs(info.delta)):info.kind
  return {saved,change,...info}
}

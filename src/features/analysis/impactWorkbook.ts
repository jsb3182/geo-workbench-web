import {validDistance,webBudget,type SourceRow} from '../snap/snap'
import {workbook} from '../table/tableReport'
import type {ImpactCriteria} from './impactFilter'

const positive=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>0

export function impactWorkbook(rows:SourceRow[],{minArea,minRatio,any}:ImpactCriteria,merge:boolean){
  if(!rows.length||rows.length>webBudget.features)throw Error('선별된 필지 수를 확인하세요.')
  let total=0,overlap=0,covered=0
  const list=rows.map(({values:v})=>{
    const {row_b,area_m2,overlap_m2,ratio_pct,coverage,zone,distance_m}=v
    if(!positive(row_b)||!Number.isSafeInteger(row_b)||!positive(area_m2)||!positive(overlap_m2)||overlap_m2>area_m2||
      !positive(ratio_pct)||ratio_pct>100||!validDistance(distance_m)||(zone!=='buffer'&&zone!=='ring')||
      (coverage!=='covered'&&coverage!=='partial'))throw Error('필지 분석 값을 확인하세요.')
    total+=area_m2
    overlap+=overlap_m2
    if(coverage==='covered')covered++
    return [row_b,coverage==='covered'?'완전 포함':'부분 포함',area_m2,overlap_m2,{percent:ratio_pct},
      zone==='buffer'?'버퍼 영역':'바깥 띠',distance_m,merge?'하나로 합치기':'필지별']
  }).sort((a,b)=>Number(a[0])-Number(b[0]))
  const rule=minArea!==null&&minRatio!==null?(any?'하나 이상':'모두 충족'):minArea===null&&minRatio===null?'전체':'입력한 조건만'
  return workbook([{
    title:'영향권 필지',widths:[14,17,23,23,19,17,15,21],filter:true,
    rows:[['원본 행','포함 구분','필지 면적(㎡)','교차 면적(㎡)','교차 비율','기준 영역','거리(m)','버퍼 방식'],...list]
  },{
    title:'선별 기준',widths:[29,38],rows:[
      ['항목','적용값'],['최소 교차 면적(㎡)',minArea??'제한 없음'],['최소 교차 비율',minRatio===null?'제한 없음':{percent:minRatio}],
      ['조건 결합',rule],['비교 방식','반올림 전 값, 기준 이상'],['면적 좌표계','EPSG:5186'],
      ['선별 필지 수',rows.length],['완전 포함',covered],['부분 포함',rows.length-covered],
      ['필지 면적 합계(㎡)',total],['교차 면적 합계(㎡)',overlap],['합계 기준','선별한 필지별 합산, 중복 면적 포함']
    ]
  }])
}

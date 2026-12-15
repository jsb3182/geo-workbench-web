import type {AnalysisSheet} from '../snap/snapLayers'
import type {SourceRow,Surface} from '../snap/snap'

export type ImpactCriteria={minArea:number|null,minRatio:number|null,any:boolean}

function minimum(value:string){
  if(value==='')return null
  return /^(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)?Number(value):NaN
}
export function impactFilter(area:string,ratio:string,any:boolean):{filter?:ImpactCriteria,error?:string}{
  const minArea=minimum(area),minRatio=minimum(ratio)
  if(minArea!==null&&!(minArea<=Number.MAX_SAFE_INTEGER))return {error:'교차 면적은 0 이상의 숫자로 입력하세요.'}
  if(minRatio!==null&&!(minRatio<=100))return {error:'교차 비율은 0~100 사이의 숫자로 입력하세요.'}
  return {filter:{minArea,minRatio,any}}
}

// 지도 피처와 내보낼 도형은 같은 순서로 다시 번호를 매긴다. row_b는 원본 행을 유지한다.
export function filterSheet(sheet:AnalysisSheet,{minArea,minRatio,any}:ImpactCriteria):AnalysisSheet|undefined{
  const rows:AnalysisSheet['rows']=[]
  const layer={...sheet.layer,faces:[] as Surface[],rows:[] as SourceRow[],vertices:0}
  let area=0
  const either=any&&minArea!==null&&minRatio!==null
  for(const {face,values:v} of sheet.layer.rows!){
    const areaMatches=Number(v.overlap_m2)>=(minArea??0)
    const ratioMatches=minRatio===100?v.coverage==='covered':Number(v.ratio_pct)>=(minRatio??0)
    const matches=either?areaMatches||ratioMatches:areaMatches&&ratioMatches
    if(!matches)continue
    const id=rows.length,geometry=sheet.layer.faces[face!]
    layer.rows.push({face:id,values:v})
    layer.faces.push(geometry)
    const parts=geometry.type==='Polygon'?[geometry.coordinates]:geometry.coordinates
    for(const polygon of parts)for(const ring of polygon)layer.vertices+=ring.length
    rows.push({...sheet.rows[face!],id})
    area+=Number(v.area_m2)
  }
  if(rows.length)return {...sheet,layer,rows,area,selected:undefined}
}

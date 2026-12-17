import type {Polygon, MultiPolygon, Geometry} from 'geojson'

export type Surface=Polygon|MultiPolygon
export type Attributes=Record<string,string|number|boolean|Uint8Array|null>
export type SourceRow={fid?:string,values:Attributes,face?:number}
export type Format='gpkg'|'shp'|'csv'|'xlsx'
export type Layer={
  projectId?:string
  projectEdits?:number
  rows?:SourceRow[]
  warning?:string
  groupPackage?:boolean
  xyOnly?:boolean
  name:string
  crs:string
  wkt?:string
  faces:Surface[]
  records?:string[]
  vertices?:number
  source:{size:number}
}
export const codes=['4326','5186','5179','5181','5185','5187','5188','3857']
export const maxLayers=8
export const webBudget={features:20000,vertices:400000,pairs:100000,entries:512,timeout:60000}
export type Usage={features:number,vertices:number}
export const bufferSpec={min:0.1,max:50000,segments:12}
export function validDistance(value:unknown):value is number{
  return typeof value==='number'&&Number.isFinite(value)&&value>=bufferSpec.min&&value<=bufferSpec.max
}
export const webLimit=20*1024*1024
export type Scope='all'|'within'|'between'
export type Index={layer:number,row:number}
export type Finding={
  a:Index,b:Index
  type:'틈새'|'중첩'|'정점 불일치'|'보정 불가'
  distance:number,area:number
}
export type Review={count:number,pairs:number,findings:Finding[],overview:Surface[]}
export type Preview={
  changed:boolean
  before:Surface,after:Surface,originalReference:Surface,reference:Surface,focus:Geometry
  beforeArea:number,afterArea:number,vertexDiff:number,matchPercent:number
}
export type Edit=Index&{geometry:Surface}
export const overlayNames={bands:'거리 구간',intersection:'교차',clip:'잘라내기',difference:'차집합',dissolve:'디졸브',buffer:'버퍼',ring:'바깥 띠',covered:'완전 포함',partial:'부분 포함'} as const
export type OverlayMode=keyof typeof overlayNames
// 표와 디졸브의 기준 열 목록을 같은 순서로 제한한다. 한 열 더 읽어 잘림을 알린다.
export function tableKeys(rows:SourceRow[]){
  const names=new Set<string>()
  for(const row of rows)for(const key of Object.keys(row.values)){
    names.add(key)
    if(names.size>256)return [...names]
  }
  return [...names]
}
export type Task=
  |({action:'groupPackage'}&import('../analysis/layerIntersection').ComparisonExport)
  |{action:'parcelExport',format:'xlsx',pick:import('../analysis/bandSelection').BandSelection}
  |{action:'parcelExport',format:'gpkg',layer:Layer}
  |{action:'bands',a:import('../analysis/layerIntersection').Input,b:import('../analysis/layerIntersection').Input,edges:number[]}
  |{action:'comparisonExcel',pick:import('../analysis/bandSelection').BandComparison}
  |{action:'bandExcel',stats:import('../analysis/distanceBands').BandStats,grouping?:import('../analysis/bandGroups').BandGrouping}
  |{action:'impactExcel',rows:SourceRow[],filter:import('../analysis/impactFilter').ImpactCriteria,merge:boolean}
  |{action:'impacts',target:import('../analysis/layerIntersection').Input,region:Layer}
  |{action:'buffer',a:import('../analysis/layerIntersection').Input,distance:number,merge:boolean}
  |{action:'dissolve',a:import('../analysis/layerIntersection').Input,field:string|null}
  |{action:'overlay',split:boolean,a:import('../analysis/layerIntersection').Input,b:import('../analysis/layerIntersection').Input}
  |{action:'read',files:File[],remaining:number,available:number,used:Usage}
  |{action:'display',layer:Layer,index:number}
  |{action:'inspect',layers:Layer[],scope:Scope,sync:boolean,local:boolean,tolerance:number,anchor:number}
  |{action:'preview',index:number}
  |{action:'apply',index:number}
  |{action:'export',overlayMode?:OverlayMode,selection?:boolean,format:Format,layers:Layer[],log:string[][]}

import type {Polygon, MultiPolygon, Geometry} from 'geojson'

export type Surface=Polygon|MultiPolygon
export type Layer={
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
  before:Surface,after:Surface,reference:Surface,focus:Geometry
  beforeArea:number,afterArea:number,vertexDiff:number,matchPercent:number
}
export type Task=
  |{action:'read',files:File[],remaining:number,available:number,used:Usage}
  |{action:'inspect',layers:Layer[],scope:Scope,sync:boolean,local:boolean}
  |{action:'preview',index:number}

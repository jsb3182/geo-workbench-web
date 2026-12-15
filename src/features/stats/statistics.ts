import InteriorPoint from 'jsts/org/locationtech/jts/algorithm/InteriorPoint.js'
import type {Feature,Geometry} from 'geojson'
import GeometryFactory from 'jsts/org/locationtech/jts/geom/GeometryFactory.js'
import GeoJSONReader from 'jsts/org/locationtech/jts/io/GeoJSONReader.js'
import GeoJSONWriter from 'jsts/org/locationtech/jts/io/GeoJSONWriter.js'
import OverlayOp from 'jsts/org/locationtech/jts/operation/overlay/OverlayOp.js'
import DistanceOp from 'jsts/org/locationtech/jts/operation/distance/DistanceOp.js'
import {feature,shape,xy,type XY} from '../../core/geo'

export const colors={result:'#135ad7',building:'#087e71',accident:'#cc3347',work:'#bd5506',block:'#762da7',
  other:'#566278',safe:'#915919',camera:'#00777d',forecast:'#3543c0'}
export type Kind=keyof typeof colors
export type Entry={id:string,kind:Kind,x:number,y:number,name:string,detail?:string,url?:string,blocked?:boolean,original?:Kind}
export type Hit=Entry&{distance:number,row?:Feature,cell?:XY}
export type Filter='all'|'intersect'|'within'
export const palette=['#a4e4df','#4fc1bc','#138d9b','#135e87','#223e70']
export function tiles([w,s,e,n]:number[]){
  if(e<=124||w>=132||n<=33||s>=39)return []
  return Array.from({length:221},(_,i)=>i).filter(i=>{
    const x=123.75+i%17*0.5,y=32.75+Math.floor(i/17)*0.5
    return x<e&&x+0.5>w&&y<n&&y+0.5>s
  })
}
export function rect(w:number,s:number,e:number,n:number):Geometry{
  return {type:'Polygon',coordinates:[[[w,s],[e,s],[e,n],[w,n],[w,s]]]}
}
const reader=new GeoJSONReader(new GeometryFactory()),writer=new GeoJSONWriter()
const point=(coordinates:XY)=>reader.read({type:'Point',coordinates})
export function summarize(bounds:number[],rows:Feature[],traffic:Entry[],mode:Filter,radius:number,buildings:Feature[]=[]){
  const hits:Hit[]=[], cells:{count:number,geometry:Geometry}[]=[]
  const [w,s,e,n]=bounds
  let skipped=0
  if(!(w<e&&s<n))return {hits,cells,skipped}
  const center:XY=[(w+e)/2,(s+n)/2]
  const origin=xy(center,4326,5186),target=point(origin),viewport=reader.read(rect(w,s,e,n))
  const inside=([x,y]:number[])=>x>=w&&x<=e&&y>=s&&y<=n
  const addPoint=(v:Entry,row?:Feature)=>{
    if(!inside([v.x,v.y]))return
    const [x,y]=xy([v.x,v.y],4326,5186)
    const distance=Math.hypot(x-origin[0],y-origin[1])
    if(mode==='all'||distance<=radius)hits.push({...v,distance,row})
  }
  for(const item of traffic)addPoint(item)
  function addShape(row:Feature,i:number,kind:'building'|'result'){
    const p=row.properties
    const name=String(p?.name||p?.buld_nm||p?.address||p?.pnu||p?.title||((kind==='building'?'건물 ':'작업 객체 ')+(i+1)))
    const id=(kind==='building'?'b':'w')+i
    const g=row.geometry
    if(g.type==='Point'){
      addPoint({id,kind,name,x:g.coordinates[0],y:g.coordinates[1]},row)
      return
    }
    const original=reader.read(g)
    if(!viewport.getEnvelopeInternal().intersects(original.getEnvelopeInternal()))return
    const covered=viewport.getEnvelopeInternal().contains(original.getEnvelopeInternal())
    const cut=covered?original:OverlayOp.intersection(viewport,original)
    if(cut.isEmpty())return
    const visible=reader.read(shape(covered?g:writer.write(cut) as Geometry,4326,5186))
    const [a,b]=DistanceOp.nearestPoints(target,visible)
    const distance=Math.hypot(a.x-b.x,a.y-b.y)
    if(mode!=='all'&&distance>radius)return
    if(mode==='within'){
      const whole=covered?visible:reader.read(shape(g,4326,5186))
      if(whole.getCoordinates().some((v:XYPoint)=>Math.hypot(v.x-a.x,v.y-a.y)>radius))return
    }
    // 도형의 화면 밖 중심점 대신 화면 안의 실제 도형 위에 한 번 집계한다.
    const inner=InteriorPoint.getInteriorPoint(cut)
    const [x,y]=xy([b.x,b.y])
    hits.push({id,kind,name,distance,x,y,row,cell:mode==='intersect'?[x,y]:[inner.x,inner.y]})
  }
  for(const [kind,source] of [['result',rows],['building',buildings]] as const){
    source.forEach((row,i)=>{try{addShape(row,i,kind)}catch{skipped++}})
  }
  hits.sort((a,b)=>a.distance-b.distance)
  const bins=new Map<number,number>()
  const cols=8,lines=8,dx=(e-w)/cols,dy=(n-s)/lines
  for(const hit of hits){
    const [x,y]=hit.cell||[hit.x,hit.y]
    const ix=Math.max(0,Math.min(cols-1,Math.floor((x-w)/dx)))
    const iy=Math.max(0,Math.min(lines-1,Math.floor((y-s)/dy)))
    const key=iy*cols+ix
    bins.set(key,(bins.get(key)||0)+1)
  }
  for(const [key,count] of bins){
    const x=w+key%cols*dx,y=s+Math.floor(key/cols)*dy
    cells.push({geometry:rect(x,y,x+dx,y+dy),count})
  }
  return {hits,cells,skipped}
}
type XYPoint={x:number,y:number}
export function ring([w,s,e,n]:number[],radius:number){
  const [x,y]=xy([(w+e)/2,(s+n)/2],4326,5186)
  const points=Array.from({length:96},(_,i)=>xy([x+radius*Math.cos(i*Math.PI/48),y+radius*Math.sin(i*Math.PI/48)]))
  return feature({type:'Polygon',coordinates:[[...points,points[0]]]},{role:'radius'})
}
export function shade(count:number,max:number){
  return palette[max===1?2:Math.round((count-1)/(max-1)*(palette.length-1))]
}

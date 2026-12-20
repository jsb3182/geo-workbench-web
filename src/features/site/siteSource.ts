import type {Feature,Polygon,MultiPolygon} from 'geojson'
import {xy,type XY} from '../../core/geo'
import {nationalTiles,terrainSurface} from '../street/nationalTiles'
import {terrainPoints,side,half,spacing} from '../flood/floodModel'
import {frame} from '../terrain/terrain'
import {center,type Grid} from './sight'
import type {Block} from './blocks'
import type {Road} from './water'

import type {InjectionKey} from 'vue'

export type Inputs={
  layers:()=>{name:string,features:Feature[]}[]
  routes:()=>Feature[]
  model:()=>((text:string)=>Promise<string>)|undefined
  enable:()=>Promise<void>
  status:()=>string
}
export const siteInputs:InjectionKey<Inputs>=Symbol('부지 입력')
export type Kind='terrain'|'public'|'seoul'|'wide'
export type Location={grid:Grid,blocks:Block[],at:XY,built:string,kind:Kind,source:string,version:string}
export type Settings={from:number,to:number,eye:number,target:number,radius:number,date:string,minute:number,interval:number,
  rain:number,duration:number,loss:number,plan:Option[],roads:Road[],lots:Lot[]}
export type Option={line:XY[],height:number,paved:number}
export type Lot={id:string,polygons:XY[][][]}

export const localServer=typeof location!=='undefined'&&['localhost','127.0.0.1'].includes(location.hostname)
export function localPoint(at:XY,p:number[]):XY{
  if(!(p[0]>=124&&p[0]<132.5&&p[1]>=32&&p[1]<40))throw Error('국내 WGS84 좌표를 선택하세요.')
  const [x,y]=xy(p.slice(0,2),4326,5186),[u,v]=xy(at,4326,5186)
  return [x-u,v-y]
}
export function world(at:XY,[x,y]:XY){
  const [u,v]=xy(at,4326,5186)
  return xy([u+x,v-y],5186,4326)
}
export function polygons(at:XY,face:Polygon|MultiPolygon){
  const polys=face.type==='Polygon'?[face.coordinates]:face.coordinates
  let count=0
  return polys.map(poly=>poly.map(ring=>ring.map(p=>{
    if(++count>3000)throw Error('필지당 정점 3,000개 이내로 선택하세요.')
    return localPoint(at,p)
  })))
}

async function city(at:XY,signal:AbortSignal){
  if(!localServer)throw Error('서울 원본은 로컬 서버에서만 엽니다.')
  const [east,north]=xy(at,4326,5186)
  const r=await fetch('/api/site/seoul',{method:'POST',signal,redirect:'error',mode:'same-origin',credentials:'omit',
    referrerPolicy:'no-referrer',headers:{'Content-Type':'application/json'},body:JSON.stringify({east,north})})
  if(!r.ok)throw Error('서울 건물 색인과 로컬 서버 연결 또는 선택 위치를 확인하세요.')
  const rows=await r.json()
  if(!Array.isArray(rows)||!rows.length||rows.length>1500)throw Error('서울 원본의 건물을 확인할 수 없습니다.')
  let count=0
  return rows.map(([,box,h,f,shape]):Block=>{
    if(!Array.isArray(box)||!Array.isArray(shape)||shape.length>1000||h!==null&&!(h>0&&h<=1000)||f!==null&&!(f>0&&f<=200))
      throw Error('건물 속성을 확인하세요.')
    const ok=h&&(!f||h/f>=1.8&&h/f<=8)
    return {name:'국토교통부 서울 건물',height:ok?h:null,floors:f,heightSource:ok?'record':'assumed',
      rings:shape.map((ring:number[][])=>ring.map(([x,y])=>{
        if(++count>80000||!Number.isFinite(x+y)||Math.abs(x-east)>6000||Math.abs(y-north)>6000)throw Error('서울 외곽 범위를 확인하세요.')
        return [x-east,north-y] as XY
      }))}
  })
}
export async function loadSite(at:XY,kind:Kind,signal:AbortSignal):Promise<Location>{
  if(kind==='wide'){
    const {surface,built,version}=await terrainSurface(at,signal)
    const grid:Grid={n:61,d:30,z:new Float64Array(61*61)}
    const {dx,dy}=frame(at)
    for(let i=0;i<grid.z.length;i++){
      const [x,y]=world(at,center(grid,i))
      grid.z[i]=surface.height((x-at[0])/dx,(at[1]-y)/dy)
    }
    return {grid,blocks:[],built,version,at,kind,source:'광역 지형'}
  }
  const data=await nationalTiles(terrainPoints(at),signal,kind==='public'?'detail':'bare')
  const {heights:h,built,version}=data
  const grid:Grid={n:side,d:spacing,z:Float64Array.from({length:side*side},(_,i)=>{
    const j=i+Math.floor(i/side)
    return (h[j]+h[j+1]+h[j+side+1]+h[j+side+2])/4
  })}
  const blocks=kind==='seoul'?await city(at,signal):data.buildings
  if(kind==='public'&&(data.buildError||!blocks.length))throw Error('건물 자료가 확인되지 않습니다. 지형만 선택하거나 위치를 바꾸세요.')
  if(!grid.z.some(Number.isFinite))throw Error('분석할 육지가 없습니다.')
  const source=kind==='seoul'?'국토교통부 GIS건물통합정보 서울 · 2026-12-09':kind==='public'?'전국 공개 건물':'지형만'
  return {grid,blocks,built,version,at,kind,source}
}
export function defaults(g:Grid):Settings{
  return {from:Math.floor(g.n/2)*g.n+Math.floor(g.n/2),to:Math.floor(g.n/2)*g.n+Math.floor(g.n*.8),eye:1.6,target:1.6,
    radius:g.d===30?900:half,date:new Date(Date.now()+9*3600000).toISOString().slice(0,10),minute:840,interval:30,
    rain:50,duration:30,loss:5,plan:[{line:[],height:12,paved:50},{line:[],height:18,paved:50}],roads:[],lots:[]}
}

import {xy,type XY} from '../../core/geo'
import type {Building} from './streetData'
import {half,side,spacing} from '../flood/floodModel'

export type HeightAt=(x:number,z:number)=>number
export const flat:HeightAt=()=>0

// 3D 평면의 각 사각형을 북동쪽과 남서쪽을 잇는 선으로 나눈다. 보행자와 카메라도 같은 면에 놓는다.
export function groundAt(h:Float64Array):HeightAt{
  if(h.length!==(side+1)**2||h.some(v=>!Number.isFinite(v)||v< -500||v>4000))
    throw Error('브이월드 지형 범위를 확인하세요.')
  const base=h[(h.length-1)/2]
  return (x,z)=>{
    const u=Math.min(side,Math.max(0,(x+half)/spacing))
    const v=Math.min(side,Math.max(0,(z+half)/spacing))
    const col=Math.min(side-1,Math.floor(u)),row=Math.min(side-1,Math.floor(v))
    const a=u-col,b=v-row,k=row*(side+1)+col
    const ne=h[k+1],sw=h[k+side+1]
    return (a+b<=1?h[k]*(1-a-b)+ne*a+sw*b:h[k+side+2]*(a+b-1)+ne*(1-b)+sw*(1-a))-base
  }
}

// 각 지형 정점을 WMTS 웹 메르카토르 타일 좌표로 바꾼다. 영상의 맨 위가 북쪽이다.
export function textureGrid(points:XY[]){
  const zoom=18,n=2**zoom
  const invalid=()=>Error('영상 타일 범위를 확인하세요.')
  if(points.length!==(side+1)**2)throw invalid()
  let left=n,right=0,top=n,bottom=0
  const grid=points.map(([lon,lat])=>{
    if(!(lon>=123.9&&lon<=132.6&&lat>=31.9&&lat<=40.1))throw invalid()
    const x=(lon+180)*n/360,y=(1-Math.asinh(Math.tan(lat*Math.PI/180))/Math.PI)*n/2
    left=Math.min(left,Math.floor(x));right=Math.max(right,Math.floor(x))
    top=Math.min(top,Math.floor(y));bottom=Math.max(bottom,Math.floor(y))
    return [x,y]
  })
  const cols=right-left+1,rows=bottom-top+1
  if(cols>5||rows>5)throw invalid()
  const uv=new Float32Array(2*points.length)
  grid.forEach(([x,y],i)=>{uv[2*i]=(x-left)/cols;uv[2*i+1]=1-(y-top)/rows})
  return {left,top,cols,rows,zoom,uv}
}

export function buildingPoint(center:XY,building:Building){
  const [e,n]=xy(center,4326,5186)
  const ring=building.rings[0],xs=ring.map(p=>p[0]),zs=ring.map(p=>p[1])
  return xy([e+(Math.min(...xs)+Math.max(...xs))/2,n-(Math.min(...zs)+Math.max(...zs))/2],5186,4326)
}

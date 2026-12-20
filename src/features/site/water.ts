import {simulate,side,wetDepth,type Conditions} from '../flood/floodModel'
import {cell,type Grid} from './sight'
import type {XY} from '../../core/geo'

export function storm(g:Grid,c:Conditions,paved:number){
  if(g.n!==side||g.d!==4||!Number.isFinite(paved)||paved<0||paved>100)throw Error('근거리 격자와 불투수율을 확인하세요.')
  const blocked=Uint8Array.from(g.z,(z,i)=>!Number.isFinite(z)?2:(g.owner?.[i]??-1)!==-1?1:0)
  const ground=Float64Array.from(g.z,z=>Number.isFinite(z)?z:0)
  const {frames,outflow,removed}=simulate({size:g.n,ground,blocked},{...c,pervious:100-paved})
  const input=blocked.reduce((s,b)=>s+(b!==2?16:0),0)*c.rain*c.duration/60000
  const last=frames.at(-1)!,retained=last.depth.reduce((a,b)=>a+16*b,0),infiltration=last.infiltrated!
  const residual=input-outflow-removed-retained-infiltration
  if(!Number.isFinite(residual)||Math.abs(residual)>Math.max(.02,input*.00001))throw Error('물수지 검증에 실패했습니다.')
  const duration=new Uint16Array(g.z.length)
  for(const frame of frames.slice(0,-1))frame.depth.forEach((v,i)=>{if(v>=wetDepth)duration[i]+=2})
  return {frames,blocked,duration,input,outflow,removed,infiltration,retained,residual}
}
export type Road={line:XY[],ground:boolean}
// 격자선과 만나는 지점에서 선분을 잘라 각 부분의 실제 길이를 집계한다.
export function roadRisk(g:Grid,roads:Road[],depth:Float32Array){
  let wet=0,unknown=0,dry=0
  const sections:{a:XY,b:XY,state:number}[]=[]
  for(const {line,ground} of roads)for(let k=1;k<line.length;k++){
    const [x,y]=line[k-1],dx=line[k][0]-x,dy=line[k][1]-y
    const length=Math.hypot(dx,dy)
    if(!Number.isFinite(length))throw Error('도로 좌표를 확인하세요.')
    if(!length)continue
    const ts=[0,1]
    for(let i=0;i<=g.n;i++){
      const boundary=(i-g.n/2)*g.d
      const a=(boundary-x)/dx,b=(boundary-y)/dy
      if(a>0&&a<1)ts.push(a)
      if(b>0&&b<1)ts.push(b)
    }
    ts.sort((a,b)=>a-b)
    const at=(t:number):XY=>[x+t*dx,y+t*dy]
    for(let j=1;j<ts.length;j++){
      const a=ts[j-1],b=ts[j],dist=(b-a)*length
      if(dist<1e-7)continue
      const i=cell(g,...at((a+b)/2))
      const state=!ground||!Number.isFinite(g.z[i])||!Number.isFinite(depth[i])||(g.owner?.[i]??-1)!==-1?3:depth[i]>=wetDepth?2:1
      if(state===3)unknown+=dist
      else if(state===2)wet+=dist
      else dry+=dist
      sections.push({a:at(a),b:at(b),state})
      if(sections.length>50000)throw Error('더 짧은 경로를 선택하세요.')
    }
  }
  return {wet,unknown,dry,sections}
}

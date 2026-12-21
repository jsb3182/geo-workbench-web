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
export const changeNames=['양쪽 미만','새 침수','침수 해소','양쪽 침수','비교 제외']
// 건물이 생기거나 사라진 자리는 두 안의 공통 지표가 아니다.
export function waterChange(a:Float32Array,b:Float32Array,maskA:Uint8Array,maskB:Uint8Array){
  if(!a.length||[b,maskA,maskB].some(m=>m.length!==a.length))throw Error('강우 격자가 일치하지 않습니다.')
  const areas=[0,0,0,0,0]
  const values=Uint8Array.from(a,(h,i)=>{
    const k=maskA[i]||maskB[i]||!Number.isFinite(h)||!Number.isFinite(b[i])?4:
      (h>=wetDepth?2:0)+(b[i]>=wetDepth?1:0)
    areas[k]+=16
    return k
  })
  return {areas,values}
}
export type Crossing={wet:number,dry:number,unknown:number,reasons:Record<string,number>}
export function firstContact(series:Crossing[]){
  const at=series.findIndex(r=>r.wet>0)
  return at>=0?at*2+'분':series.some(r=>r.unknown>0)?'보류 구간 있음':'겹침 없음'
}
export function reasonText(v:Crossing){
  return Object.entries(v.reasons).map(([reason,len])=>reason+' '+Number(len.toFixed(2))+' m').join(' · ')||'없음'
}
export type Road={line:XY[],ground:boolean}
// 격자선과 만나는 지점에서 선분을 잘라 각 부분의 실제 길이를 집계한다.
type Segment={a:XY,b:XY,road:number,dist:number,cellIndex:number,reason:string}
type Section=Omit<Segment,'cellIndex'>&{state:number,depth:number|null}

function splitRoads(g:Grid,roads:Road[]){
  const segments:Segment[]=[]
  for(const [road,{line,ground}] of roads.entries())for(let k=1;k<line.length;k++){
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
      const a=ts[j-1],b=ts[j],u=at(a),v=at(b),dist=Math.hypot(v[0]-u[0],v[1]-u[1])
      if(dist<1e-7)continue
      const i=cell(g,...at((a+b)/2))
      const reason=!ground?'지상 미확인':i<0?'범위 밖':!Number.isFinite(g.z[i])?'표고 결측':
        (g.owner?.[i]??-1)!==-1?'건물':''
      if(segments.length>=50000)throw Error('더 짧은 경로를 선택하세요.')
      segments.push({a:u,b:v,road,dist,cellIndex:i,reason})
    }
  }
  return segments
}

// 도로와 칸의 교점은 한 안에서 고정된다. 수심과 결측 여부는 매 시각 다시 판독한다.
function summarize(g:Grid,count:number,segments:Segment[],depth:Float32Array,details?:Section[]){
  if(depth.length!==g.z.length)throw Error('경로의 수심 격자를 확인하세요.')
  let wet=0,unknown=0,dry=0
  const perRoad=Array.from({length:count},():Crossing=>({wet:0,dry:0,unknown:0,reasons:{}}))
  for(const segment of segments){
    const {cellIndex:i,road,dist}=segment
    const reason=segment.reason||(!Number.isFinite(depth[i])?'수심 결측':'')
    const state=reason?3:depth[i]>=wetDepth?2:1
    const part=perRoad[road]
    if(reason){
      unknown+=dist;part.unknown+=dist
      part.reasons[reason]=(part.reasons[reason]??0)+dist
    }else if(state===2){wet+=dist;part.wet+=dist}
    else{dry+=dist;part.dry+=dist}
    if(details)details.push({a:segment.a,b:segment.b,road,dist,state,reason,depth:reason?null:depth[i]})
  }
  return {wet,unknown,dry,perRoad}
}

export function roadRisk(g:Grid,roads:Road[],depth:Float32Array){
  const sections:Section[]=[]
  return {...summarize(g,roads.length,splitRoads(g,roads),depth,sections),sections}
}

export function roadSeries(g:Grid,roads:Road[],frames:ReadonlyArray<{depth:Float32Array}>){
  const segments=splitRoads(g,roads)
  return frames.map(f=>summarize(g,roads.length,segments,f.depth))
}

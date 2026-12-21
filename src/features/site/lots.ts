import type {XY} from '../../core/geo'
import {center,type Grid} from './sight'

const area=(ring:XY[])=>Math.abs(ring.reduce((sum,[x,y],i)=>{
  const [u,v]=ring[(i+1)%ring.length]
  return sum+x*v-u*y
},0))/2
// 사각 격자와 각 고리의 교차부만 합산한다. 안쪽 고리는 빼고 격자 밖 면적은 별도로 남긴다.
function clip(ring:XY[],axis:number,edge:number,sign:number){
  const out:XY[]=[]
  let a=ring.at(-1)!
  for(const b of ring){
    const keep=(b[axis]-edge)*sign>=0
    if(keep!==((a[axis]-edge)*sign>=0)){
      const t=(edge-a[axis])/(b[axis]-a[axis])
      out.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t])
    }
    if(keep)out.push(b)
    a=b
  }
  return out
}
export function parts(g:Grid,polygons:XY[][][]){
  let total=0
  const weights=new Float64Array(g.z.length)
  for(const rings of polygons)for(const [r,ring] of rings.entries()){
    const sign=r?-1:1
    total+=area(ring)*sign
    const xs=ring.map(p=>p[0]),ys=ring.map(p=>p[1]),h=g.d/2
    const l=Math.min(...xs)-h,b=Math.min(...ys)-h,t=Math.max(...ys)+h,u=Math.max(...xs)+h
    for(let i=0;i<weights.length;i++){
      const [x,y]=center(g,i)
      if(x<=l||x>=u||y<=b||y>=t)continue
      const strip=clip(clip(ring,0,x-h,1),0,x+h,-1)
      weights[i]+=sign*area(clip(clip(strip,1,y-h,1),1,y+h,-1))
    }
  }
  const used=weights.reduce((a,b)=>a+b,0)
  if(!(total>0)||used>total+.001||weights.some(w=>!Number.isFinite(w)||w<-.0001||w>g.d*g.d+.0001))
    throw Error('필지 경계의 면적 또는 겹침을 확인하세요.')
  return {total,weights,outside:Math.max(0,total-used)}
}
export type Parts=ReturnType<typeof parts>
export const changes=['계속 보임','새로 가림','새로 보임','계속 가림','비교 불가']
export const change=(a:number,b:number)=>a===1?b===1?0:b===2?1:4:a===2?b===1?2:b===2?3:4:4
export function compareLots(p:Parts,a:Uint8Array,b:Uint8Array){
  const areas=[0,0,0,0,p.outside]
  p.weights.forEach((w,i)=>areas[change(a[i],b[i])]+=w)
  const valid=areas[0]+areas[1]+areas[2]+areas[3]
  return {areas,total:p.total,ratio:valid>1e-6?100*areas[1]/valid:null}
}

import type {Building} from '../street/streetData'
import type {XY} from '../../core/geo'
import {cell,center,type Grid} from './sight'

export type Block=Building&{planned?:boolean}
export const source={record:'명시 높이',floors:'층수 환산',satellite:'위성 추정',assumed:'가정 높이'}
export function covers(rings:XY[][],x:number,y:number){
  let inFace=false
  for(const ring of rings){
    let [u,v]=ring.at(-1)!
    for(const [a,b] of ring){
      if((v>y)!==(b>y)&&x<u+(a-u)*(y-v)/(b-v))inFace=!inFace
      u=a;v=b
    }
  }
  return inFace
}
function pixels(g:Grid,rings:XY[][]){
  const xs=rings[0].map(p=>p[0]),ys=rings[0].map(p=>p[1])
  const offset=(v:number)=>Math.max(0,Math.min(g.n-1,Math.floor(v/g.d+g.n/2)))
  const indices:number[]=[]
  const right=offset(Math.max(...xs)),bottom=offset(Math.max(...ys))
  for(let y=offset(Math.min(...ys));y<=bottom;y++)for(let x=offset(Math.min(...xs));x<=right;x++){
    const i=y*g.n+x
    if(covers(rings,...center(g,i)))indices.push(i)
  }
  return indices
}
export function rooftops(g:Grid,blocks:Block[]){
  const owner=new Int32Array(g.z.length).fill(-1),roof=g.z.slice()
  const footprints=blocks.map(({rings},id)=>{
    const cells=pixels(g,rings)
    for(const i of cells)owner[i]=owner[i]===-1?id:-2
    return cells
  })
  // 표면고를 지붕 밑 지면으로 오인하지 않도록 건물 밖의 인접 표본으로만 기단을 추정한다.
  footprints.forEach((cells,id)=>{
    const b=blocks[id],ring=new Set<number>()
    for(const i of cells){
      for(const j of [i%g.n?i-1:-1,i%g.n<g.n-1?i+1:-1,i-g.n,i+g.n])
        if(owner[j]===-1&&Number.isFinite(g.z[j]))ring.add(j)
    }
    const around=Array.from(ring,i=>g.z[i]).sort((a,b)=>a-b)
    const h=b.height
    const valid=around.length>=3&&h&&h>0&&around.at(-1)!-around[0]<=5&&b.heightSource!=='assumed'
    const top=valid?around[Math.floor(around.length/2)]+h!:NaN
    for(const i of cells)roof[i]=owner[i]===id&&g.z[i]<=top+.5?Math.max(g.z[i],top):NaN
  })
  return {...g,roof,owner}
}
const turn=([x,y]:XY,[u,v]:XY,[a,b]:XY)=>(u-x)*(b-y)-(v-y)*(a-x)
export function design(g:Grid,ring:XY[],height:number):Block{
  if(!Number.isFinite(height)||height<1||height>300||ring.length<3||ring.length>32||
    ring.some(([x,y])=>!Number.isFinite(x+y)||cell(g,x,y)<0))throw Error('영역 안의 꼭짓점 3~32개와 높이 1~300 m를 지정하세요.')
  for(let i=0;i<ring.length;i++){
    const a=ring[i],b=ring[(i+1)%ring.length]
    if(!turn(a,b,ring[(i+2)%ring.length]))throw Error('겹치거나 일직선인 꼭짓점을 정리하세요.')
    for(let j=i+2;j<ring.length;j++){
      if(!i&&j===ring.length-1)continue
      const c=ring[j],d=ring[(j+1)%ring.length]
      if(turn(a,b,c)*turn(a,b,d)<=0&&turn(c,d,a)*turn(c,d,b)<=0&&
        [0,1].every(k=>Math.max(a[k],b[k])>=Math.min(c[k],d[k])&&Math.max(c[k],d[k])>=Math.min(a[k],b[k])))
        throw Error('외곽선이 교차합니다.')
    }
  }
  const ids=pixels(g,[ring])
  if(!ids.length||ids.some(i=>!Number.isFinite(g.z[i])||(g.owner?.[i]??-1)!==-1))
    throw Error('지형이 확인된 빈 격자에 건물을 그리세요. 기존 건물과 겹치거나 너무 작은 배치는 제외합니다.')
  return {rings:[ring.map(([x,y])=>[x,y])],height,planned:true,floors:null,name:'가상 건물'}
}

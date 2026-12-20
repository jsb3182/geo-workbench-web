import type {XY} from '../../core/geo'

export type Grid={n:number,d:number,z:Float64Array,roof?:Float64Array,owner?:Int32Array}
export type Vision={from:number,to:number,eye:number,target:number,radius:number}
export const labels=['범위 밖','보임','가려짐','판단 불가']
export const center=(g:Grid,i:number):XY=>[(i%g.n+.5-g.n/2)*g.d,(Math.floor(i/g.n)+.5-g.n/2)*g.d]
export function cell(g:Grid,x:number,y:number){
  const i=Math.floor(x/g.d+g.n/2),j=Math.floor(y/g.d+g.n/2)
  return i>=0&&i<g.n&&j>=0&&j<g.n?j*g.n+i:-1
}
function validate(g:Grid,v:Vision){
  if(!Number.isInteger(g.n)||g.n<2||g.n>101||g.z.length!==g.n**2||!(g.d>0&&g.d<=30)||
    ![v.from,v.to].every(i=>Number.isInteger(i)&&i>=0&&i<g.z.length)||
    ![v.eye,v.target].every(h=>Number.isFinite(h)&&h>=0&&h<=300)||!(v.radius>0&&v.radius<=2000))
    throw Error('관찰점·높이·분석 반경을 확인하세요.')
}
// 칸 중심을 잇는 선을 긴 축으로 한 칸씩 따라간다. 공백을 넘겨 가시 판정을 내리지 않는다.
function trace(g:Grid,v:Vision,to:number,samples?:{floor:number,top:number,ray:number,i:number}[]){
  const {from}=v,n=g.n,x=from%n,y=Math.floor(from/n)
  const dx=to%n-x,dy=Math.floor(to/n)-y,steps=Math.max(1,Math.abs(dx),Math.abs(dy))
  const distance=Math.hypot(dx,dy)*g.d
  const start=g.z[from]+v.eye,end=g.z[to]+v.target
  let hit=-1,gap=false
  for(let k=0;k<=steps;k++){
    const i=Math.round(y+k*dy/steps)*n+Math.round(x+k*dx/steps)
    const floor=g.z[i],top=g.roof?.[i]??floor,ray=start+(end-start)*k/steps
    if(!Number.isFinite(top)||!Number.isFinite(floor))gap=true
    else if(hit<0&&top>ray+1e-7)hit=i
    samples?.push({floor,top,ray,i})
  }
  const state=distance>v.radius?0:gap?3:hit>=0?2:1
  return {state,hit:state===2?hit:-1,distance}
}
export function sight(g:Grid,v:Vision){
  validate(g,v)
  const samples:{floor:number,top:number,ray:number,i:number}[]=[]
  return {...trace(g,v,v.to,samples),samples}
}
export function visibilityNote(area:number[]){
  const valid=area[1]+area[2]
  if(!valid)return '반경 안에 판정 가능한 칸이 없습니다. 관찰점이 지형 공백이나 높이가 불명확한 건물 안에 있는지 확인하고 건물 외곽 밖으로 옮겨 보세요.'
  return '판정 가능한 면적 기준 가시율 '+(100*area[1]/valid).toLocaleString('ko-KR',{maximumFractionDigits:2})+'%. 반경 밖과 미확인 면적은 제외합니다.'
}
export function views(g:Grid,v:Vision){
  validate(g,v)
  const area=[0,0,0,0],cells=new Uint8Array(g.z.length)
  for(let i=0;i<cells.length;i++){
    const c=trace(g,v,i).state
    cells[i]=c;area[c]+=g.d*g.d
  }
  return {cells,area}
}

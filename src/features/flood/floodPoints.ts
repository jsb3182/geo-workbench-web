import type {FloodLayer,Result} from './floodModel'
import {depthTrace} from './floodTiming'

export type Point={id:number,cell:number}

// 번호가 지도와 그래프의 색을 결정하므로 삭제해도 나머지 지점은 다시 매기지 않는다.
export function addPoint(points:Point[],cell:number,blocked:Uint8Array){
  if(!Number.isInteger(cell)||cell<0||cell>=blocked.length)return '지도 안의 지면을 눌러 주세요.'
  if(blocked[cell])return '건물 밖의 지면을 눌러 주세요.'
  if(points.some(p=>p.cell===cell))return '이미 선택한 칸입니다.'
  const id=[1,2,3].find(n=>!points.some(p=>p.id===n))
  if(!id)return '최대 3곳입니다. 지점을 지운 뒤 추가하세요.'
  return [...points,{id,cell}].sort((a,b)=>a.id-b.id)
}

export function pointLines(points:Point[],result:Result,layer:FloodLayer){
  const seq=layer==='a'?result.frames:layer==='b'?result.comparison:undefined
  if(!seq)throw Error('비교할 강우 조건을 확인하세요.')
  return points.map(({id,cell})=>({...depthTrace(seq,cell),name:String(id),slot:id}))
}

type Anchor={id:number,x:number,y:number}
export type Label=Anchor&{left:number,top:number}

// 지면의 원점은 고정하고 번호만 옮겨서 가까운 칸을 구별한다.
export function placeLabels(anchors:Anchor[],width:number,height:number){
  const labels:Label[]=[]
  for(const p of anchors){
    if(!(p.x>=0&&p.x<=width&&p.y>=0&&p.y<=height))continue
    // 모서리에서 가까운 후보가 모두 겹치면 지름 두 배 이상 떨어진 가로 세 자리를 확인한다.
    const start=Math.max(12,Math.min(width-112,p.x-50))-p.x
    const offsets=[[0,-25],[25,0],[-25,0],[0,25],[0,-51],[51,0],[-51,0],[0,51]]
    for(const [dx,dy] of [...offsets,[start,0],[start+50,0],[start+100,0]]){
      const left=Math.min(width-12,Math.max(12,p.x+dx))
      const top=Math.min(height-12,Math.max(12,p.y+dy))
      if(labels.some(l=>Math.hypot(l.left-left,l.top-top)<24))continue
      labels.push({...p,left,top})
      break
    }
  }
  return labels
}

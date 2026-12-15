import Distance from 'jsts/org/locationtech/jts/algorithm/Distance.js'
import Coordinate from 'jsts/org/locationtech/jts/geom/Coordinate.js'
import type {XY} from '../../core/geo'
import type {Building} from './streetData'

export type RouteState={points:XY[],length:number,distance:number,editing:boolean,walking:boolean,message:string}
export type RouteAction='edit'|'undo'|'clear'|'finish'|'walk'|'exit'|'pause'|'resume'

const span=([x,z]:XY,[u,v]:XY)=>Math.hypot(x-u,z-v)

// 한 걸음보다 얇은 벽도 지나치지 않도록 새 선분 전체와 모든 고리 경계를 대조한다.
function blocked(from:XY,point:XY,buildings:Building[]){
  const a=new Coordinate(...from),b=new Coordinate(...point)
  const [x,z]=point
  for(const {rings} of buildings){
    let inside=false
    for(const ring of rings){
      let prev=new Coordinate(...ring[ring.length-1])
      for(const [u,v] of ring){
        const cur=new Coordinate(u,v)
        if(Distance.segmentToSegment(a,b,prev,cur)<.75)return true
        if((v>z)!==(prev.y>z)&&x<u+(prev.x-u)*(z-v)/(prev.y-v))inside=!inside
        prev=cur
      }
    }
    if(inside)return true
  }
  return false
}

// 장면의 x는 동쪽, z는 남쪽이다. 경사에 관계없이 수평 길이로 지점을 찾는다.
export function routePose(points:XY[],meters:number){
  for(let i=1;i<points.length;i++){
    const [x,z]=points[i-1],[u,v]=points[i]
    const length=span(points[i-1],points[i])
    if(meters<=length||i===points.length-1){
      const t=Math.min(1,Math.max(0,meters/length))
      return {x:x+(u-x)*t,z:z+(v-z)*t,dx:(u-x)/length,dz:(v-z)/length}
    }
    meters-=length
  }
  throw Error('통학로의 출발점과 도착점을 지정하세요.')
}

export function schoolPath(buildings:Building[],limit:number){
  let points:XY[]=[],length=0,distance=0,walking=false,message=''
  let mode:'street'|'edit'|'overview'|'walk'='street'
  function replace(next:XY[]){
    points=next
    length=points.reduce((sum,p,i)=>i?sum+span(points[i-1],p):sum,0)
    distance=0;walking=false;message=''
  }
  function pick(point?:XY){
    if(mode!=='edit')return
    if(!point||!point.every(n=>Number.isFinite(n)&&Math.abs(n)<=limit)){
      message='지도 범위 안쪽의 지면을 선택하세요.';return
    }
    if(points.length>=48){message='경로는 48점까지 지정할 수 있습니다.';return}
    const prev=points.at(-1)
    if(prev&&span(prev,point)<1){message='이전 지점에서 1m 이상 떨어진 곳을 선택하세요.';return}
    if(prev&&length+span(prev,point)>1500){message='통학로 길이는 1,500m까지입니다.';return}
    if(blocked(prev??point,point,buildings)){
      message='건물을 통과하거나 외벽과 너무 가깝습니다. 0.75m 이상 떨어진 곳에 점을 찍으세요.';return
    }
    replace([...points,point])
  }
  function seek(meters:number){
    if(!length||!Number.isFinite(meters))return
    mode='walk';walking=false
    distance=Math.max(0,Math.min(length,meters))
    message=distance===length?'목적지에 도착했습니다.':''
  }
  function advance(elapsed:number){
    if(!walking||!(elapsed>0))return
    distance+=elapsed*1.32
    if(distance>=length)seek(length)
  }
  function action(name:RouteAction){
    message=''
    walking=false
    if(name==='exit')mode='street'
    else if(name==='edit')mode='edit'
    else if(name==='undo'){mode='edit';replace(points.slice(0,-1))}
    else if(name==='clear'){mode='edit';replace([])}
    else if(name==='pause')return
    else if(!length)message='출발점과 도착점을 지정하세요.'
    else if(name==='finish')mode='overview'
    else{
      if(distance>=length)distance=0
      mode='walk';walking=true
    }
  }
  return {action,advance,pick,seek,get mode(){return mode},
    get state():RouteState{return {points,length,distance,editing:mode==='edit',walking,message}}}
}

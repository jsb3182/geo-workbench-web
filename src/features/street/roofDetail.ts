import * as T from 'three'
import type {Building} from './streetData'
import type {XY} from '../../core/geo'

// 실측 지붕 형태가 없는 곳의 시각적 마감이다. 원본 외곽·높이와 침수 계산은 변경하지 않는다.
export function gable(data:Building,bands:number|null,relief:number){
  const {rings,height}=data
  if(rings.length!==1||rings[0].length!==4||!height||height<3||height>11.5||(bands??0)>3)return
  const ring=rings[0]
  const edges=ring.map(([x,z],i)=>{
    const [u,v]=ring[(i+1)%4]
    return {x:u-x,z:v-z,len:Math.hypot(u-x,v-z)}
  })
  // 지도 반올림 오차만 허용하고 뒤틀린 사각형·오목한 면·자기 교차는 제외한다.
  const turn=Math.sign(edges[0].x*edges[1].z-edges[0].z*edges[1].x)
  for(let i=0;i<4;i++){
    const a=edges[i],b=edges[(i+1)%4]
    if(a.len<3.5||a.len>28||Math.abs(a.len-edges[(i+2)%4].len)>.06*a.len||
      turn*(a.x*b.z-a.z*b.x)<.998*a.len*b.len)return
  }
  const long=edges[0].len+edges[2].len>=edges[1].len+edges[3].len?0:1
  const span=(edges[1-long].len+edges[3-long].len)/2
  if(span>15||edges[long].len>4*span)return
  // 처마를 낮추되 가장 높은 기초점과 각 층의 창문 높이를 확보한다.
  const rise=Math.min(1.8,height*.18,span*.17,height-2.2*(bands||1),height-relief/2-2.1)
  if(rise<.45)return
  const corners=Array.from({length:4},(_,i)=>ring[(long+(turn>0?i:1-i)+4)%4])
  return {corners,rise,span}
}

const finishes=['#697483','#875041','#637c71','#56728e','#89514b','#786c63','#536575','#826058']
type Section={x:number,y:number,z:number}
export function roofDetail(shape:NonNullable<ReturnType<typeof gable>>,peak:number,style:number,wall:T.Color){
  const {corners:[a,b,c,d],rise,span}=shape
  const tile=new T.Color(finishes[style])
  const eave=tile.clone().multiplyScalar(.55),ridge=tile.clone().multiplyScalar(1.4)
  const xyz:number[]=[],rgb:number[]=[],uv:number[]=[]
  const corner=(p:XY,q:XY,t:number,y:number):Section=>({x:p[0]+(q[0]-p[0])*t,y,z:p[1]+(q[1]-p[1])*t})
  const triangle=(p:Section,q:Section,r:Section,shade:T.Color)=>{
    for(const v of [p,q,r]){
      xyz.push(v.x,v.y,v.z)
      rgb.push(shade.r,shade.g,shade.b)
      uv.push(.45,.45)
    }
  }
  const lip=.14/span,cap=.12/span
  const low=peak-rise
  // 실제 네 변을 선형 보간해 용마루와 처마 모두 외곽 안쪽에서 끝낸다.
  const strips=[0,lip,.5-cap,.5,.5+cap,1-lip,1].map(t=>{
    const y=low+2*(rise-.05)*Math.min(t,1-t)+(t===.5?.05:0)
    return [corner(a,d,t,y),corner(b,c,t,y)]
  })
  const left=corner(a,d,.5,low),right=corner(b,c,.5,low)
  const shades=[eave,tile,ridge,ridge,tile,eave]
  for(let i=0;i<shades.length;i++){
    const [p,q]=strips[i],[s,r]=strips[i+1]
    triangle(p,s,q,shades[i]);triangle(q,s,r,shades[i])
    triangle(left,s,p,wall);triangle(right,q,r,wall)
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(xyz,3))
  g.setAttribute('color',new T.Float32BufferAttribute(rgb,3))
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  g.computeVertexNormals()
  return g
}

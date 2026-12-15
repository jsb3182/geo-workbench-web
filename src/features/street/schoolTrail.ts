import * as T from 'three'
import type {XY} from '../../core/geo'
import type {HeightAt} from './streetGround'
import {routePose,type RouteState} from './schoolPath'

// 지형에 맞춘 띠, 방향 화살표와 지점 표시를 단일 메시로 묶는다.
function ribbon(points:XY[],at:HeightAt){
  const geometry=new T.BufferGeometry(),positions:number[]=[],colors:number[]=[]
  const border=new T.Color('#ffffff'),blue=new T.Color('#0764dc')
  function triangle(a:XY,b:XY,c:XY,color:T.Color,offset:number){
    for(const [x,z] of [a,b,c]){
      positions.push(x,at(x,z)+offset,z)
      colors.push(color.r,color.g,color.b)
    }
  }
  function disk(p:XY,r:number,color:T.Color,height:number){
    const rim=(i:number):XY=>[p[0]+r*Math.cos(i*Math.PI/12),p[1]+r*Math.sin(i*Math.PI/12)]
    for(let i=0;i<24;i++)triangle(p,rim(i),rim(i+1),color,height)
  }
  for(let i=1;i<points.length;i++){
    const [x,z]=points[i-1],[u,v]=points[i]
    const length=Math.hypot(u-x,v-z),dx=(u-x)/length,dz=(v-z)/length
    const p=(d:number,w:number):XY=>[x+d*dx-w*dz,z+d*dz+w*dx]
    // 보폭보다 촘촘하게 나눠 경사진 구간에서도 선이 지면에서 뜨지 않도록 한다.
    function strip(a:number,b:number,left:number,right:number,color:T.Color){
      triangle(p(a,left),p(b,left),p(a,right),color,.12)
      triangle(p(b,left),p(b,right),p(a,right),color,.12)
    }
    for(let a=0;a<length;a+=.65){
      const b=Math.min(length,a+.65)
      strip(a,b,-.75,-.5,border)
      strip(a,b,-.5,.5,blue)
      strip(a,b,.5,.75,border)
    }
    for(let d=5;d<length-2;d+=8)triangle(p(d-1,-.4),p(d-1,.4),p(d+.55,0),border,.18)
  }
  points.forEach((p,i)=>{
    const first=i===0,end=i===points.length-1,r=first||end?1.9:.85
    disk(p,r,border,.22)
    disk(p,r-.3,first?new T.Color('#008055'):end?new T.Color('#cf451c'):blue,.27)
  })
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  return geometry
}

export function schoolTrail(scene:T.Scene,camera:T.PerspectiveCamera,at:HeightAt){
  const strip=new T.Mesh(new T.BufferGeometry(),new T.MeshBasicMaterial({side:T.DoubleSide,vertexColors:true,fog:false}))
  const cursor=new T.Mesh(new T.SphereGeometry(.75,16,10),new T.MeshBasicMaterial({color:'#ffc038',fog:false}))
  strip.visible=cursor.visible=false
  scene.add(strip,cursor)
  let previous:XY[]|undefined
  return ({points,distance,length}:RouteState,eye:boolean)=>{
    if(previous!==points){
      strip.geometry.dispose()
      strip.geometry=ribbon(points,at)
      strip.visible=!!points.length
      previous=points
    }
    cursor.visible=!eye&&distance>0&&distance<length
    if(!eye&&!cursor.visible)return
    const p=routePose(points,distance),height=at(p.x,p.z)
    if(!eye){cursor.position.set(p.x,height+.96,p.z);return}
    const ahead=routePose(points,distance+3)
    const dx=ahead.x-p.x,dz=ahead.z-p.z,s=Math.hypot(dx,dz)
    const x=p.x+4*(s>.1?dx/s:p.dx),z=p.z+4*(s>.1?dz/s:p.dz)
    camera.position.set(p.x,height+1.65,p.z)
    camera.lookAt(x,height+1.42+T.MathUtils.clamp(at(x,z)-height,-1.5,1.5),z)
  }
}

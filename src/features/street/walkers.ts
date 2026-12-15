import * as T from 'three'
import {poseAt,type Path} from './streetData'
import type {HeightAt} from './streetGround'

// 보폭은 미터로 계산한다. 발이 디딘 동안 몸만 앞으로 가고, 다른 발은 무릎을 굽혀 넘긴다.
export function walkers(scene:T.Scene,paths:Path[],demo:boolean,atGround:HeightAt){
  const tops=['#CF5939','#2e455f','#e5af42','#e4ece9','#b14752','#348784','#e8c4b5','#54557f']
  const pants=['#334054','#395777','#776459','#263341','#434348']
  const hair=['#362829','#493934','#322e2c','#55362b']
  const skin=['#f0bf99','#d89f76','#e5ad86','#ba805c']
  const people=paths.flatMap((path,i)=>Array.from({length:demo?7:Math.min(5,Math.ceil(Math.hypot(path.dx,path.dz)/24))},(_,k)=>{
    const n=i*13+k*7
    const start=demo?12*k+6+(i*4.31+k*1.73)%10:3+18*k
    const reverse=i%2===1
    return {path,n,start:reverse?2*Math.hypot(path.dx,path.dz)-start:start,speed:1.08+.09*(n%7),scale:.9+(n%8)*.022}
  }))
  const mesh=new T.InstancedMesh(new T.SphereGeometry(1,9,6),new T.MeshLambertMaterial(),people.length*32)
  mesh.frustumCulled=false;mesh.castShadow=true
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  scene.add(mesh)
  const local=new T.Object3D(),root=new T.Object3D(),matrix=new T.Matrix4()
  const up=new T.Vector3(0,1,0),dir=new T.Vector3(),color=new T.Color()
  let idx=0,init=true
  function part(c:string,x:number,y:number,z:number,w:number,h:number,d:number,axis?:T.Vector3){
    local.position.set(x,y,z);local.scale.set(w,h,d)
    if(axis)local.quaternion.setFromUnitVectors(up,axis)
    else local.quaternion.identity()
    local.updateMatrix()
    mesh.setMatrixAt(idx,matrix.multiplyMatrices(root.matrix,local.matrix))
    if(init)mesh.setColorAt(idx,color.set(c))
    idx++
  }
  function bone(c:string,x:number,y:number,z:number,y2:number,z2:number,r:number){
    dir.set(0,y2-y,z2-z)
    const size=dir.length()*.5+r*.61
    part(c,x,(y+y2)/2,(z+z2)/2,r,size,r,dir.normalize())
  }
  return (seconds:number)=>{
    idx=0
    for(const {path,n,start,speed,scale} of people){
      const at=start+speed*seconds,p=poseAt(path,at)
      const phase=(at/(1.34*scale)+n*.19)%1
      const y=demo&&Math.abs(p.x)>5.49&&Math.abs(p.z)>5.49?.13:atGround(p.x,p.z)
      root.position.set(p.x,y,p.z);root.rotation.y=p.angle;root.scale.setScalar(scale);root.updateMatrix()
      const top=tops[n%tops.length],trousers=pants[n%5],face=skin[n%4],cap=hair[n%4]
      const hip=.924-.045*Math.cos(phase*4*Math.PI)
      part(trousers,0,hip,0,.164,.126,.123)
      part(top,0,hip+.268,.012,.187,.355,.139)
      part(top,0,hip+.434,.02,.218,.119,.13)
      part(face,0,hip+.56,.024,.075,.122,.074)
      part(face,0,hip+.691,.044,.116,.147,.122)
      part(cap,0,hip+.76,.018,.127,.108,.138)
      part(cap,0,hip+.68,-.048,.11,n%3?.114:.219,.086)
      part(face,0,hip+.673,.16,.018,.022,.022)
      for(const side of [-1,1]){
        part('#282125',side*.044,hip+.692,.156,.012,.014,.009)
        part(face,side*.111,hip+.684,.021,.017,.031,.022)
      }
      part('#9b5649',0,hip+.638,.151,.026,.005,.005)
      if(n%3===1)part('#273c4c',0,hip+.275,-.141,.17,.217,.102)
      if(n%5===0)part(cap,0,hip+.828,-.085,.076,.078,.074)
      for(const side of [-1,1]){
        const t=(phase+(side===1?.5:0))%1
        const swing=Math.max(0,t*2-1)
        const foot=t<.5?.335-t*1.34:-.335*Math.cos(Math.PI*swing)
        const lift=.144*Math.sin(Math.PI*swing)
        const ankle=.095+lift,mid=(ankle+hip)*.5
        const bend=Math.sqrt(Math.max(.0001,.43**2-((hip-ankle)**2+foot**2)/4))
        const knee=foot*.5+bend
        bone(trousers,side*.087,hip,0,mid,knee,.081)
        bone(trousers,side*.087,mid,knee,ankle,foot,.062)
        part(n%3?'#f5efe4':'#302f31',side*.087,.068+lift,foot+.053,.076,.068,.151)
        const arm=-.168*Math.cos(Math.PI*2*t)
        const elbow=hip+.176+Math.abs(arm)*.2
        bone(top,side*.199,hip+.437,.014,elbow,arm,.077)
        const wrist=elbow-.232+arm*arm*3
        bone(top,side*.208,elbow,arm,wrist,arm*1.64+.084,.059)
        part(face,side*.212,wrist-.045,arm*1.64+.103,.048,.079,.052)
      }
    }
    init=false;mesh.count=idx;mesh.instanceMatrix.needsUpdate=true
  }
}

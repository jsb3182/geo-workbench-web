import type {XY} from '../../core/geo'

export type Facade={ring:XY[],base:number,roof:number}
type Vec={x:number,y:number,z:number}
type Corner={low:Vec,high:Vec}
type Edge={a:Corner,b:Corner,length:number,shift:Vec,columns:number,floors:number,level:number,seed:number}
const limit=12000

function turn(a:XY,b:XY,c:XY){
  return (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
}

// 내부 고리는 전달받지 않는다. 순서가 뒤집힌 외곽은 반대로 순회해 언제나 바깥을 향한다.
function winding(ring:XY[]){
  if(!Array.isArray(ring)||ring.length<3||ring.length>128)return 0
  for(const p of ring)if(!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite)||
    p[0]<124||p[0]>132.5||p[1]<32||p[1]>40)return 0
  let area=0
  const n=ring.length
  for(let i=0;i<n;i++){
    const a=ring[i],b=ring[(i+1)%n]
    if(a[0]===b[0]&&a[1]===b[1])return 0
    area+=turn(ring[0],a,b)
    for(let j=i+2;j<n;j++){
      if(i===0&&j===n-1)continue
      const c=ring[j],d=ring[(j+1)%n]
      if(Math.min(a[0],b[0])>Math.max(c[0],d[0])||Math.max(a[0],b[0])<Math.min(c[0],d[0])||
        Math.min(a[1],b[1])>Math.max(c[1],d[1])||Math.max(a[1],b[1])<Math.min(c[1],d[1]))continue
      if(turn(a,b,c)*turn(a,b,d)<=0&&turn(c,d,a)*turn(c,d,b)<=0)return 0
    }
  }
  return Math.abs(area)<1e-9?0:Math.sign(area)
}

function exterior(a:Corner,b:Corner){
  // 벽의 가로 벡터와 위쪽 벡터의 외적을 지구 중심 직교좌표계에서 정규화한다.
  const dx=b.low.x-a.low.x,dy=b.low.y-a.low.y,dz=b.low.z-a.low.z
  const ux=a.high.x-a.low.x,uy=a.high.y-a.low.y,uz=a.high.z-a.low.z
  const x=dy*uz-dz*uy,y=dz*ux-dx*uz,z=dx*uy-dy*ux,len=Math.hypot(x,y,z)
  if(!Number.isFinite(len)||len<.001)return
  return {x:.07*x/len,y:.07*y/len,z:.07*z/len}
}

function plan(C:any,faces:Facade[]){
  const edges:Edge[]=[]
  let total=0
  for(const {ring,base,roof} of faces.slice(0,65)){
    if(!Number.isFinite(base)||!Number.isFinite(roof)||base< -201||roof>4200)continue
    const h=roof-base
    if(h<2.7||h>1001)continue
    const direction=winding(ring)
    if(!direction)continue
    const corners=(direction>0?ring:[...ring].reverse()).map(([lon,lat])=>({
      low:C.Cartesian3.fromDegrees(lon,lat,base),high:C.Cartesian3.fromDegrees(lon,lat,roof)
    }))
    const floors=Math.max(1,Math.round(h/3.25))
    const seed=Math.abs(Math.round(1e6*(ring[0][0]+ring[0][1])))
    for(let i=0;i<corners.length;i++){
      const a=corners[i],b=corners[(i+1)%corners.length]
      const length=Math.hypot(a.low.x-b.low.x,a.low.y-b.low.y,a.low.z-b.low.z)
      if(!(length>=2.7&&length<=200))continue
      const columns=Math.max(1,Math.round((length-.9)/3.05))
      if(total+floors*columns>limit)continue
      const shift=exterior(a,b)
      if(!shift)continue
      edges.push({a,b,length,shift,columns,floors,level:h/floors,seed})
      total+=columns*floors
    }
  }
  return {edges,total}
}

// 유리와 하단틀은 단일 불투명 배치다. 별도 그림·조명·피킹 객체를 만들지 않는다.
export function windowPrimitive(C:any,faces:Facade[]):any|undefined{
  if(!C?.Primitive||!C.Geometry||!C.GeometryAttribute||!C.GeometryInstance||!C.BoundingSphere?.fromVertices||
    !C.Cartesian3?.fromDegrees||!C.PerInstanceColorAppearance||C.ComponentDatatype?.DOUBLE==null||
    C.ComponentDatatype.UNSIGNED_BYTE==null||C.PrimitiveType?.TRIANGLES==null)return
  try{
    const {edges,total}=plan(C,faces)
    if(!total)return
    const pos=new Float64Array(total*8*3),colors=new Uint8Array(total*8*4)
    const indices=total*8>65535?new Uint32Array(total*12):new Uint16Array(total*12)
    let k=0,j=0
    for(const {a,b,length,shift,columns,floors,level,seed} of edges){
      const span=(length-.8)/columns
      const width=Math.min(1.94,span*(seed%2?.63:.55))/length
      const sill=.105/level,glass=Math.min(.53,1.75/level)
      function vertex(u:number,v:number,rgb:number){
        const ax=a.low.x+(a.high.x-a.low.x)*v,ay=a.low.y+(a.high.y-a.low.y)*v,az=a.low.z+(a.high.z-a.low.z)*v
        pos[3*k]=ax+(b.low.x+(b.high.x-b.low.x)*v-ax)*u+shift.x
        pos[3*k+1]=ay+(b.low.y+(b.high.y-b.low.y)*v-ay)*u+shift.y
        pos[3*k+2]=az+(b.low.z+(b.high.z-b.low.z)*v-az)*u+shift.z
        colors[4*k]=rgb>>16;colors[4*k+1]=(rgb>>8)&255;colors[4*k+2]=rgb&255;colors[4*k+3]=255
        k++
      }
      function pane(u:number,v:number,end:number,dark:number,light:number){
        const n=k
        vertex(u,v,dark);vertex(u+width,v,dark)
        vertex(u+width,end,light);vertex(u,end,light)
        indices[j++]=n;indices[j++]=n+1;indices[j++]=n+2
        indices[j++]=n;indices[j++]=n+2;indices[j++]=n+3
      }
      for(let floor=0;floor<floors;floor++){
        for(let col=0;col<columns;col++){
          const u=(.4+(col+.5)*span)/length-width/2,v=(floor+.28)/floors
          const tone=(seed+3*floor+col)%11
          pane(u,v,(floor+.28+glass)/floors,tone===0?0x696452:0x253d50,
            tone===0?0xb9b59f:tone<5?0x66889c:0x4d6e7d)
          pane(u,v-sill/floors,v,0x939897,0xe6e3d8)
        }
      }
    }
    const attributes={
      position:new C.GeometryAttribute({componentDatatype:C.ComponentDatatype.DOUBLE,componentsPerAttribute:3,values:pos}),
      color:new C.GeometryAttribute({componentDatatype:C.ComponentDatatype.UNSIGNED_BYTE,componentsPerAttribute:4,normalize:true,values:colors})
    }
    const geometry=new C.Geometry({attributes,indices,primitiveType:C.PrimitiveType.TRIANGLES,
      boundingSphere:C.BoundingSphere.fromVertices(pos)})
    return new C.Primitive({geometryInstances:new C.GeometryInstance({geometry}),
      appearance:new C.PerInstanceColorAppearance({flat:true,translucent:false}),
      asynchronous:false,allowPicking:false,releaseGeometryInstances:true})
  }catch{return}
}

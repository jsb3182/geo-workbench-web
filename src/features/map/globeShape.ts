import proj4 from 'proj4'
import GeoJSONReader from 'jsts/org/locationtech/jts/io/GeoJSONReader.js'
import GeometryFactory from 'jsts/org/locationtech/jts/geom/GeometryFactory.js'
import IsValidOp from 'jsts/org/locationtech/jts/operation/valid/IsValidOp.js'
import {xy,type XY} from '../../core/geo'
import {completeBuildings} from '../street/autoBuildings'
import type {Building} from '../street/streetData'

export type GlobeShape={
  rings:XY[][],probes:XY[],height:number,source:NonNullable<Building['heightSource']>
}

const reader=new GeoJSONReader(new GeometryFactory())
const wgs=proj4('EPSG:5186','EPSG:4326')
const distance2=([x,z]:XY,[a,b]:XY)=>(x-a)**2+(z-b)**2

// 일괄 교차 검수 전에 이상 면을 개별 제외한다. 고리 정점은 끝에 첫 점을 반복하지 않는다.
function usable(b:Building){
  if(!Array.isArray(b?.rings)||!b.rings.length||b.rings.length>9)return false
  let n=0
  for(const ring of b.rings){
    if(!Array.isArray(ring)||ring.length<3||(n+=ring.length)>128)return false
    if(ring.some(p=>!Array.isArray(p)||p.length!==2||!p.every(v=>Number.isFinite(v)&&Math.abs(v)<1100)))return false
    if(ring.some((p,i)=>distance2(p,ring[(i+1)%ring.length])<.0001))return false
  }
  try{
    const coordinates=b.rings.map(r=>[...r,r[0]])
    const polygon=reader.read({type:'Polygon',coordinates})
    return polygon.getArea()>=9&&IsValidOp.isValid(polygon)
  }catch{return false}
}

function bounds({rings:[outer]}:Building){
  const xs=outer.map(p=>p[0]),zs=outer.map(p=>p[1])
  const x=Math.min(...xs),z=Math.min(...zs),w=Math.max(...xs)-x,d=Math.max(...zs)-z
  const center:XY=[x+w/2,z+d/2]
  return {x,z,w,d,center,distance:distance2(center,[0,0])}
}

// 검사점이 건물 모서리나 안뜰 경계에 놓이면 바로 옆의 실제 건물을 감지할 수 있다.
function clearance([x,z]:XY,rings:XY[][]){
  let min=Infinity
  for(const ring of rings){
    let [a,b]=ring[ring.length-1]
    for(const [u,v] of ring){
      const dx=u-a,dz=v-b
      const t=Math.max(0,Math.min(1,((x-a)*dx+(z-b)*dz)/(dx*dx+dz*dz)))
      min=Math.min(min,(x-a-t*dx)**2+(z-b-t*dz)**2)
      a=u;b=v
    }
  }
  return min
}

// 중앙과 양쪽을 가로지르는 절단선에서 안뜰을 뺀 내부 구간만 사용한다.
// 첫 점은 중앙에 가깝고 여유가 큰 곳, 나머지는 앞서 골랐던 점에서 먼 곳을 택한다.
function interior(rings:XY[][],{x,z,w,d,center}:ReturnType<typeof bounds>){
  const candidates:{p:XY,space:number}[]=[]
  for(const axis of [0,1]){
    const across=1-axis
    for(const f of [.5,.25,.75,.1,.9,.04,.96]){
      const line=axis===0?z+f*d:x+f*w
      const cuts:number[]=[]
      for(const ring of rings){
        let a=ring[ring.length-1]
        for(const b of ring){
          if((a[across]>line)!==(b[across]>line)){
            cuts.push(a[axis]+(line-a[across])*(b[axis]-a[axis])/(b[across]-a[across]))
          }
          a=b
        }
      }
      cuts.sort((a,b)=>a-b)
      for(let i=1;i<cuts.length;i+=2){
        const lo=cuts[i-1],len=cuts[i]-lo
        if(len<1)continue
        for(const fraction of [.5,.25,.75]){
          const v=lo+len*fraction,p:XY=axis===0?[v,line]:[line,v]
          const space=clearance(p,rings)
          if(space>=.25)candidates.push({p,space})
        }
      }
    }
  }
  const probes:XY[]=[]
  for(let i=0;i<3;i++){
    let best:XY|undefined,score=0
    for(const {p,space} of candidates){
      const gap=i?Math.min(...probes.map(q=>distance2(p,q))):Infinity
      if(gap<1)continue
      const rank=i?Math.sqrt(space)*gap:space/(1+4*distance2(p,center)/(w*w+d*d))
      if(rank>score){best=p;score=rank}
    }
    if(!best)break
    probes.push(best)
  }
  return probes
}

export function globeShapes(center:XY,rows:Building[]):GlobeShape[]{
  const [lon,lat]=center
  if(!Number.isFinite(lon)||!Number.isFinite(lat)||lon<124||lon>132.5||lat<32||lat>40||rows.length>999)return []
  const [east,north]=xy(center,4326,5186)
  // 거리 모델은 동쪽이 +x, 남쪽이 +z다. 최종 후보와 내부 검사점만 경위도로 변환한다.
  const world=([x,z]:XY)=>wgs.forward<XY>([east+x,north-z])
  const selected=completeBuildings([],rows.filter(usable))
    .map(data=>({data,box:bounds(data)})).sort((a,b)=>a.box.distance-b.box.distance)
  let total=0
  const out:GlobeShape[]=[]
  for(const {data:{rings,height,heightSource},box} of selected){
    if(out.length>=300||total>=6000)break
    const count=rings.reduce((sum,r)=>sum+r.length,0)
    if(!height||!heightSource||total+count>6000)continue
    const probes=interior(rings,box)
    if(probes.length!==3)continue
    out.push({rings:rings.map(r=>r.map(world)),probes:probes.map(world),height,source:heightSource})
    total+=count
  }
  return out
}

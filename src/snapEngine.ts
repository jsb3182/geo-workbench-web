import proj4 from 'proj4'
import Orientation from 'jsts/org/locationtech/jts/algorithm/Orientation.js'
import Envelope from 'jsts/org/locationtech/jts/geom/Envelope.js'
import GeometryFactory from 'jsts/org/locationtech/jts/geom/GeometryFactory.js'
import type Coordinate from 'jsts/org/locationtech/jts/geom/Coordinate.js'
import type Polygon from 'jsts/org/locationtech/jts/geom/Polygon.js'
import type MultiPolygon from 'jsts/org/locationtech/jts/geom/MultiPolygon.js'
import GeoJSONReader from 'jsts/org/locationtech/jts/io/GeoJSONReader.js'
import GeoJSONWriter from 'jsts/org/locationtech/jts/io/GeoJSONWriter.js'
import STRtree from 'jsts/org/locationtech/jts/index/strtree/STRtree.js'
import DistanceOp from 'jsts/org/locationtech/jts/operation/distance/DistanceOp.js'
import OverlayOp from 'jsts/org/locationtech/jts/operation/overlay/OverlayOp.js'
import GeometrySnapper from 'jsts/org/locationtech/jts/operation/overlay/snap/GeometrySnapper.js'
import BufferOp from 'jsts/org/locationtech/jts/operation/buffer/BufferOp.js'
import IsValidOp from 'jsts/org/locationtech/jts/operation/valid/IsValidOp.js'
import type {Finding,Index,Layer,Preview,Review,Scope,Surface} from './snap'

const reader=new GeoJSONReader(new GeometryFactory()),writer=new GeoJSONWriter()
const radius=0.5
// JSTS는 허용오차 미만을 비교한다. 정확히 5cm인 경계를 포함하도록 1nm의 수치 여유를 둔다.
const snapTolerance=0.05+1e-9
type Face=Polygon|MultiPolygon
for(const [code,lon,north] of [[5181,127,500000],[5185,125,600000],[5186,127,600000],[5187,129,600000],[5188,131,600000]]){
  proj4.defs('EPSG:'+code,'+proj=tmerc +lat_0=38 +lon_0='+lon+' +k=1 +x_0=200000 +y_0='+north+' +ellps=GRS80 +units=m +no_defs')
}
proj4.defs('EPSG:5179','+proj=tmerc +lat_0=38 +lon_0=127.5 +k=0.9996 +x_0=1000000 +y_0=2000000 +ellps=GRS80 +units=m +no_defs')

function project(layer:Layer){
  const source=layer.crs==='wkt'?layer.wkt:'EPSG:'+layer.crs
  if(!source||!layer.crs)throw Error(layer.name+'의 좌표계를 지정하세요.')
  let transform:import('proj4').Converter
  try{transform=proj4(source,'EPSG:5186')}catch{throw Error(layer.name+'의 좌표계를 직접 선택하세요.')}
  function point([x,y]:number[]){
    if(layer.crs==='4326'&&(Math.abs(x)>180||Math.abs(y)>90))throw Error()
    const [u,v]=layer.crs==='5186'?[x,y]:transform.forward([x,y])
    if(!Number.isFinite(u)||!Number.isFinite(v))throw Error()
    // 투영 왕복 시 생기는 미세한 수치 차이를 제거한다.
    return [Math.round(u*1e6)/1e6,Math.round(v*1e6)/1e6]
  }
  return layer.faces.map((g,i):Face=>{
    try{
      const parts=(g.type==='Polygon'?[g.coordinates]:g.coordinates).map(poly=>poly.map(ring=>ring.map(point)))
      const face:Face=reader.read(parts.length===1?{type:'Polygon',coordinates:parts[0]}:{type:'MultiPolygon',coordinates:parts})
      if(!IsValidOp.isValid(face)||!face.getArea())throw Error()
      return face
    }catch{throw Error(layer.name+' '+(i+1)+'번 면의 좌표계와 경계 유효성을 확인하세요.')}
  })
}

// 역방향 스냅에서 기준 경계에 추가되거나 이동한 정점만 찾는다.
// 기준선 고정 모드에서는 대상의 복사본에서 해당 정점을 기준 선분 위로 투영한다.
function projectToReference(target:Face,reference:Face,reverse:Face):Face{
  const key=(p:Coordinate)=>p.x+','+p.y
  const original=new Set<string>(reference.getCoordinates().map(key))
  const moved=new Set<string>(reverse.getCoordinates().map(key).filter((k:string)=>!original.has(k)))
  const result:Face=target.copy()
  const boundary=reference.getBoundary()
  for(const p of result.getCoordinates()){
    if(!moved.has(key(p)))continue
    const point=result.getFactory().createPoint(p)
    const nearest=DistanceOp.nearestPoints(point,boundary)[1]
    if(p.distance(nearest)<snapTolerance)p.setCoordinate(nearest)
  }
  result.geometryChanged()
  return result
}

// 검출은 양방향으로 하되 각 쌍의 오류와 보정 결과는 한 번만 반환한다.
function snap(a:Face,b:Face,sync:boolean){
  try{
    const [forward,reverse]:[Face,Face]=GeometrySnapper.snap(a,b,snapTolerance)
    const changedBack=!reverse.equalsExact(b)
    const after=!sync&&changedBack?projectToReference(forward,b,reverse):forward
    const reference=sync?reverse:b
    const valid=(g:Face)=>['Polygon','MultiPolygon'].includes(g.getGeometryType())&&g.getArea()>0&&IsValidOp.isValid(g)
    if(valid(after)&&(!sync||valid(reference)))return {after,reference,changed:changedBack||!after.equalsExact(a)}
  }catch{}
}
type Edge={a:Coordinate,b:Coordinate,dx:number,dy:number,length:number}
type Border={edges:Edge[],tree?:STRtree}
const borders=new WeakMap<Face,Border>()
const epsilon=1e-9
const opposing=-Math.cos(Math.PI/6)

// 외곽선과 구멍 모두 면 내부가 진행 방향 왼쪽에 오도록 읽는다.
function border(face:Face):Border{
  const cached=borders.get(face)
  if(cached)return cached
  const edges:Edge[]=[]
  for(let i=0;i<face.getNumGeometries();i++){
    const poly:Polygon=face.getGeometryN(i)
    for(let j=-1;j<poly.getNumInteriorRing();j++){
      const ring:Coordinate[]=(j<0?poly.getExteriorRing():poly.getInteriorRingN(j)).getCoordinates()
      const forward=Orientation.isCCW(ring)===(j<0)
      for(let k=1;k<ring.length;k++){
        const a=ring[forward?k-1:k],b=ring[forward?k:k-1],length=a.distance(b)
        if(length>0)edges.push({a,b,dx:(b.x-a.x)/length,dy:(b.y-a.y)/length,length})
      }
    }
  }
  const result:Border={edges}
  if(edges.length>32){
    result.tree=new STRtree()
    for(const edge of edges)result.tree.insert(new Envelope(edge.a,edge.b),edge)
  }
  borders.set(face,result)
  return result
}
const along=(p:Coordinate,e:Edge)=>(p.x-e.a.x)*e.dx+(p.y-e.a.y)*e.dy
const projectsOnto=(s:Edge,t:Edge)=>along(s.a,t)>epsilon&&along(s.b,t)<t.length-epsilon

// 반대 방향에서 30도 이내이며 서로의 투영 구간이 길이를 갖는 선분만 마주 본다.
// 각 정점에서 맞은편 선분에 내린 수선 중 검사 반경 안에서 가장 넓은 단면을 한 건 표시한다.
function opening(x:Face,y:Face,touching:boolean){
  const left=border(x),right=border(y)
  let width=touching?snapTolerance:epsilon
  let line:number[][]|undefined
  function measure(p:Coordinate,e:Edge){
    const distance=(p.x-e.a.x)*e.dy-(p.y-e.a.y)*e.dx
    if(distance<=width||distance>radius+epsilon)return
    const t=along(p,e)
    if(t< -epsilon||t>e.length+epsilon)return
    width=distance
    line=[[p.x,p.y],[p.x-distance*e.dy,p.y+distance*e.dx]]
  }
  for(const a of left.edges){
    let candidates=right.edges
    if(right.tree){
      const window=new Envelope(a.a,a.b)
      window.expandBy(radius)
      candidates=right.tree.query(window).toArray()
    }
    for(const b of candidates){
      if(a.dx*b.dx+a.dy*b.dy>opposing||!projectsOnto(a,b)||!projectsOnto(b,a))continue
      measure(a.a,b);measure(a.b,b);measure(b.a,a);measure(b.b,a)
    }
  }
  if(line)return {width,line}
}

export function inspect(layers:Layer[],scope:Scope,sync:boolean,progress:(n:number,total:number)=>void,maxPairs=Infinity){
  const faces=layers.map(project)
  const tree=new STRtree()
  const get=({layer,row}:Index)=>faces[layer][row]
  const findings:Finding[]=[]
  const openings=new Map<number,number[][]>()
  const overview:Surface[]=[]
  for(const [layer,items] of faces.entries())for(const [row,g] of items.entries()){
    tree.insert(g.getEnvelopeInternal(),{layer,row})
    overview.push(writer.write(g))
  }
  let candidates=0,pairs=0,count=0,last=0
  for(const [layer,items] of faces.entries())for(const [row,x] of items.entries()){
    const a={layer,row}
    const window=x.getEnvelopeInternal().copy()
    window.expandBy(radius)
    const neighbors:Index[]=tree.query(window).toArray()
    for(const b of neighbors){
      if(b.layer<layer||b.layer===layer&&b.row<=row)continue
      if(scope==='within'&&b.layer!==layer||scope==='between'&&b.layer===layer)continue
      if(++candidates>maxPairs)throw Error('비교 후보가 '+maxPairs.toLocaleString('ko-KR')+'쌍을 초과했습니다. 검사 범위를 줄이거나 레이어를 나누어 검사하세요.')
      const y=get(b)
      try{
        const distance=DistanceOp.distance(x,y)
        if(distance>radius)continue
        pairs++
        const area=distance===0?OverlayOp.intersection(x,y).getArea():0
        const add=(type:Finding['type'])=>findings.push({a,b,type,distance,area})
        if(area>0)add('중첩')
        else{
          const gap=opening(x,y,distance===0)
          if(gap){
            openings.set(findings.length,gap.line)
            findings.push({a,b,type:'틈새',distance:gap.width,area:0})
          }
        }
        if(distance<snapTolerance){
          const pair=snap(x,y,sync)
          if(!pair)add('보정 불가')
          else if(pair.changed)add('정점 불일치')
        }
      }catch{
        throw Error(layers[layer].name+' '+(row+1)+'번과 '+layers[b.layer].name+' '+(b.row+1)+'번 면의 경계를 확인하세요.')
      }
    }
    count++
    if(performance.now()-last>150){progress(count,overview.length);last=performance.now()}
  }
  // 자세한 보정 도형과 경계 일치율은 사용자가 선택한 쌍에 대해서만 계산한다.
  function preview(index:number):Preview{
    const {a,b,type}=findings[index],x=get(a),y=get(b)
    const {after,reference}=snap(x,y,sync)??{after:x,reference:y}
    const boundary=x.getBoundary()
    const matched=OverlayOp.intersection(boundary,BufferOp.bufferOp(y.getBoundary(),snapTolerance))
    const focus=type==='틈새'?{type:'LineString',coordinates:openings.get(index)!}:
      writer.write(type==='중첩'?OverlayOp.intersection(x,y):matched.isEmpty()?boundary:matched)
    return {before:writer.write(x),after:writer.write(after),reference:writer.write(reference),focus,
      beforeArea:x.getArea(),afterArea:after.getArea(),vertexDiff:after.getNumPoints()-x.getNumPoints(),
      matchPercent:Math.min(100,100*matched.getLength()/boundary.getLength())}
  }
  const report:Review={count,pairs,findings,overview}
  return {report,preview}
}

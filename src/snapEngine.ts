import proj4 from 'proj4'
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
export function inspect(layers:Layer[],scope:Scope,sync:boolean,progress:(n:number,total:number)=>void){
  const faces=layers.map(project)
  const tree=new STRtree()
  const get=({layer,row}:Index)=>faces[layer][row]
  const findings:Finding[]=[]
  const overview:Surface[]=[]
  for(const [layer,items] of faces.entries())for(const [row,g] of items.entries()){
    tree.insert(g.getEnvelopeInternal(),{layer,row})
    overview.push(writer.write(g))
  }
  let pairs=0,count=0,last=0
  for(const [layer,items] of faces.entries())for(const [row,x] of items.entries()){
    const a={layer,row}
    const window=x.getEnvelopeInternal().copy()
    window.expandBy(radius)
    const neighbors:Index[]=tree.query(window).toArray()
    for(const b of neighbors){
      if(b.layer<layer||b.layer===layer&&b.row<=row)continue
      if(scope==='within'&&b.layer!==layer||scope==='between'&&b.layer===layer)continue
      const y=get(b)
      try{
        const distance=DistanceOp.distance(x,y)
        if(distance>radius)continue
        pairs++
        const area=distance===0?OverlayOp.intersection(x,y).getArea():0
        const add=(type:Finding['type'])=>findings.push({a,b,type,distance,area})
        if(area>0)add('중첩')
        if(distance>0)add('틈새')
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
    const focus=type==='틈새'?{type:'LineString',coordinates:DistanceOp.nearestPoints(x,y).map(p=>[p.x,p.y])}:
      writer.write(type==='중첩'?OverlayOp.intersection(x,y):matched.isEmpty()?boundary:matched)
    return {before:writer.write(x),after:writer.write(after),reference:writer.write(reference),focus,
      beforeArea:x.getArea(),afterArea:after.getArea(),vertexDiff:after.getNumPoints()-x.getNumPoints(),
      matchPercent:Math.min(100,100*matched.getLength()/boundary.getLength())}
  }
  const report:Review={count,pairs,findings,overview}
  return {report,preview}
}

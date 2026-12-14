import type {Geometry,MultiPolygon} from 'geojson'
import STRtree from 'jsts/org/locationtech/jts/index/strtree/STRtree.js'
import GeoJSONWriter from 'jsts/org/locationtech/jts/io/GeoJSONWriter.js'
import OverlayOp from 'jsts/org/locationtech/jts/operation/overlay/OverlayOp.js'
import IsValidOp from 'jsts/org/locationtech/jts/operation/valid/IsValidOp.js'
import {project} from './snapEngine'
import {webBudget,type Layer,type SourceRow} from './snap'

export type Input={layer:Layer,ids?:number[]}

function prepare({layer,ids}:Input){
  if(layer.xyOnly===false)throw Error('2차원 면만 교차할 수 있습니다. Z·M 좌표를 확인하세요.')
  const order=ids?[...ids].sort((a,b)=>a-b):layer.faces.map((_,i)=>i)
  if(!order.length||order.some((id,i)=>!Number.isInteger(id)||!layer.faces[id]||order[i-1]===id))
    throw Error('선택한 면을 확인하세요. 전체 면을 쓰려면 범위를 변경하세요.')
  const rows=new Map<number,number>()
  layer.rows?.forEach((r,i)=>{if(r.face!==undefined)rows.set(r.face,i+1)})
  return {faces:project(layer,order),rows:order.map(id=>rows.get(id)??id+1)}
}

// 한 쌍에서 면과 접촉선이 함께 나오면 면만 하나의 다중 면으로 묶는다.
function polygons(g:Geometry):MultiPolygon['coordinates']{
  if(g.type==='Polygon')return [g.coordinates]
  if(g.type==='MultiPolygon')return g.coordinates
  return g.type==='GeometryCollection'?g.geometries.flatMap(polygons):[]
}

export function intersectLayers(left:Input,right:Input,limits:Partial<Pick<typeof webBudget,'pairs'|'features'|'vertices'>>={}){
  const budget={...webBudget,...limits}
  const a=prepare(left),b=prepare(right)
  const index=new STRtree(),writer=new GeoJSONWriter()
  b.faces.forEach((g,i)=>index.insert(g.getEnvelopeInternal(),i))
  const faces:MultiPolygon[]=[],rows:SourceRow[]=[]
  let pairs=0,vertices=0,area=0
  for(const [i,g] of a.faces.entries()){
    const hits:number[]=index.query(g.getEnvelopeInternal()).toArray()
    pairs+=hits.length
    if(pairs>budget.pairs)throw Error('교차 후보 쌍이 한도를 넘었습니다. 면을 더 적게 선택하세요.')
    for(const j of hits.sort((x,y)=>x-y)){
      const cut=OverlayOp.intersection(g,b.faces[j])
      const size=cut.getArea()
      if(size===0)continue
      if(!Number.isFinite(size)||size<0||!IsValidOp.isValid(cut))throw Error('교차 결과의 경계를 확인하세요.')
      vertices+=cut.getNumPoints()
      if(faces.length>=budget.features||vertices>budget.vertices)throw Error('결과 면이나 정점 수가 한도를 넘었습니다. 영역을 나눠 주세요.')
      const coordinates=polygons(writer.write(cut))
      if(!coordinates.length)throw Error('교차 결과에서 면을 읽을 수 없습니다.')
      rows.push({face:faces.length,values:{row_a:a.rows[i],row_b:b.rows[j],area_m2:size}})
      faces.push({type:'MultiPolygon',coordinates})
      area+=size
    }
  }
  const layer:Layer={name:'교차 영역',crs:'5186',source:{size:0},xyOnly:true,faces,rows,vertices}
  return {layer,area}
}

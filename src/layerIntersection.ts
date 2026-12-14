import type {Geometry,MultiPolygon} from 'geojson'
import STRtree from 'jsts/org/locationtech/jts/index/strtree/STRtree.js'
import GeoJSONWriter from 'jsts/org/locationtech/jts/io/GeoJSONWriter.js'
import OverlayOp from 'jsts/org/locationtech/jts/operation/overlay/snap/SnapIfNeededOverlayOp.js'
import CascadedPolygonUnion from 'jsts/org/locationtech/jts/operation/union/CascadedPolygonUnion.js'
import ArrayList from 'jsts/java/util/ArrayList.js'
import type JtsGeometry from 'jsts/org/locationtech/jts/geom/Geometry.js'
import IsValidOp from 'jsts/org/locationtech/jts/operation/valid/IsValidOp.js'
import {project} from './snapEngine'
import {webBudget,type Layer,type Attributes} from './snap'

export type Input={layer:Layer,ids?:number[]}

function prepare({layer,ids}:Input){
  if(layer.xyOnly===false)throw Error('2차원 면만 분석할 수 있습니다. Z·M 좌표를 확인하세요.')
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

type Limits=Partial<Pick<typeof webBudget,'pairs'|'features'|'vertices'>>
export type Output={layer:Layer&Required<Pick<Layer,'vertices'|'rows'>>,area:number}

function result(name:string):Output{
  return {layer:{name,crs:'5186',source:{size:0},xyOnly:true,faces:[],rows:[],vertices:0},area:0}
}

// 교차는 각 쌍을 유지한다. 자를 때는 해당 A에 닿을 수 있는 B들만 먼저 합친다.
function analyze(left:Input,right:Input,split:boolean,limits:Limits){
  const budget={...webBudget,...limits}
  const a=prepare(left),b=prepare(right)
  const index=new STRtree(),writer=new GeoJSONWriter()
  b.faces.forEach((g,i)=>index.insert(g.getEnvelopeInternal(),i))
  const inside=result(split?'잘라내기':'교차 영역'),outside=result('차집합')
  let pairs=0,vertices=0,inputArea=0
  function append(output:Output,cut:JtsGeometry|typeof a.faces[number],values:Attributes){
    const size=cut.getArea()
    if(size===0)return 0
    if(!Number.isFinite(size)||size<0||!IsValidOp.isValid(cut))throw Error('분석 결과의 경계를 확인하세요.')
    const {layer}=output
    const coordinates=polygons(writer.write(cut))
    if(!coordinates.length)throw Error('분석 결과에서 면을 읽을 수 없습니다.')
    let count=0
    for(const poly of coordinates)for(const ring of poly)count+=ring.length
    vertices+=count
    if(layer.faces.length>=budget.features||vertices>budget.vertices)throw Error('결과 면이나 정점 수가 한도를 넘었습니다. 영역을 나눠 주세요.')
    layer.rows.push({face:layer.faces.length,values:{...values,area_m2:size}})
    layer.faces.push({type:'MultiPolygon',coordinates})
    layer.vertices+=count
    output.area+=size
    return size
  }
  for(const [i,g] of a.faces.entries()){
    const hits:number[]=index.query(g.getEnvelopeInternal()).toArray()
    pairs+=hits.length
    if(pairs>budget.pairs)throw Error('분석 후보 쌍이 한도를 넘었습니다. 면을 더 적게 선택하세요.')
    hits.sort((x,y)=>x-y)
    const row_a=a.rows[i]
    if(!split){
      for(const j of hits)append(inside,OverlayOp.intersection(g,b.faces[j]),{row_a,row_b:b.rows[j]})
      continue
    }
    const source_m2=g.getArea(),values={row_a,source_m2}
    inputArea+=source_m2
    if(!hits.length){
      append(outside,g,values)
      continue
    }
    let mask=b.faces[hits[0]]
    if(hits.length>1){
      const group=new ArrayList(null)
      for(const j of hits)group.add(b.faces[j])
      mask=CascadedPolygonUnion.union(group)
      if(!mask||mask.isEmpty()||!IsValidOp.isValid(mask))throw Error('B 레이어를 합칠 수 없습니다. 경계를 확인하세요.')
    }
    const clipped=append(inside,OverlayOp.intersection(g,mask),values)
    const remaining=append(outside,clipped?OverlayOp.difference(g,mask):g,values)
    // 투영과 부동소수점 연산의 오차는 허용하되 한 행의 손실을 다른 행의 초과로 상쇄하지 않는다.
    if(Math.abs(clipped+remaining-source_m2)>Math.max(1e-6,source_m2*1e-9))
      throw Error('A의 '+row_a+'행에서 면적 합계가 일치하지 않아 결과를 폐기했습니다.')
  }
  return {inside,outside,inputArea,checked:a.faces.length}
}

export function intersectLayers(left:Input,right:Input,limits:Limits={}){
  return analyze(left,right,false,limits).inside
}
export function partitionLayers(left:Input,right:Input,limits:Limits={}){
  return analyze(left,right,true,limits)
}

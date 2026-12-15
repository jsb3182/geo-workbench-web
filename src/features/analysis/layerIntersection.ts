import type {Geometry,MultiPolygon} from 'geojson'
import STRtree from 'jsts/org/locationtech/jts/index/strtree/STRtree.js'
import GeoJSONReader from 'jsts/org/locationtech/jts/io/GeoJSONReader.js'
import GeometryFactory from 'jsts/org/locationtech/jts/geom/GeometryFactory.js'
import RelateOp from 'jsts/org/locationtech/jts/operation/relate/RelateOp.js'
import GeoJSONWriter from 'jsts/org/locationtech/jts/io/GeoJSONWriter.js'
import OverlayOp from 'jsts/org/locationtech/jts/operation/overlay/snap/SnapIfNeededOverlayOp.js'
import CascadedPolygonUnion from 'jsts/org/locationtech/jts/operation/union/CascadedPolygonUnion.js'
import ArrayList from 'jsts/java/util/ArrayList.js'
import type JtsGeometry from 'jsts/org/locationtech/jts/geom/Geometry.js'
import IsValidOp from 'jsts/org/locationtech/jts/operation/valid/IsValidOp.js'
import {project} from '../snap/snapEngine'
import {groupKey,type GroupKey} from '../../core/groupKey'
import {validDistances,type BandStats} from './distanceBands'
import BufferOp from 'jsts/org/locationtech/jts/operation/buffer/BufferOp.js'
import {originalFace,verifyComparison,type GroupSave} from './bandSelection'
import {bufferSpec,validDistance,webBudget,webLimit,type Layer,type Attributes} from '../snap/snap'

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

type Face=ReturnType<typeof project>[number]

function mergeFaces(faces:Face[]){
  if(faces.length===1)return faces[0]
  const group=new ArrayList(null)
  for(const g of faces)group.add(g)
  const merged=CascadedPolygonUnion.union(group)
  if(!merged||merged.isEmpty()||!IsValidOp.isValid(merged))throw Error('면을 합칠 수 없습니다. 경계를 확인하세요.')
  return merged
}

function writerFor(budget:Required<Limits>){
  const writer=new GeoJSONWriter()
  let vertices=0
  return function append(output:Output,cut:JtsGeometry|Face,values:Attributes){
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
}

export function dissolveLayer(input:Input,field:string|null,limits:Limits={}){
  const {faces,rows}=prepare(input),source=input.layer.rows
  if(field!==null&&!source?.some(row=>Object.hasOwn(row.values,field)))throw Error('기준 열을 확인하세요.')
  const groups=new Map<GroupKey,Face[]>()
  for(const [i,g] of faces.entries()){
    const values=source?.[rows[i]-1]?.values
    const key=field===null||!values?null:groupKey(values,field)
    const group=groups.get(key)
    if(group)group.push(g)
    else groups.set(key,[g])
  }
  const out=result('디졸브'),append=writerFor({...webBudget,...limits})
  for(const [key,group] of groups){
    const source_m2=group.reduce((sum,g)=>sum+g.getArea(),0)
    const merged=mergeFaces(group)
    const area=merged.getArea(),delta=source_m2-area
    const tolerance=Math.max(1e-6,source_m2*1e-9)
    if(!Number.isFinite(delta)||delta < -tolerance||area<=0||group.some(g=>g.getArea()>area+tolerance))
      throw Error('합친 면적이 올바르지 않아 결과를 폐기했습니다.')
    append(out,merged,{
      group_key:key===null?null:String(key),key_type:field===null?'all':key===null?'empty':typeof key,
      n_source:group.length,source_m2,overlap_m2:Math.max(0,delta)
    })
  }
  return out
}

function buffered(g:Face,distance:number):Face{
  const full=BufferOp.bufferOp(g,distance,bufferSpec.segments)
  if(!full||full.isEmpty()||!IsValidOp.isValid(full))throw Error('버퍼의 경계를 확인하세요.')
  return full
}

function expand(faces:Face[],distance:number,limit:number){
  let points=0
  return faces.map(g=>{
    const full=buffered(g,distance)
    points+=full.getNumPoints()
    if(points>limit)throw Error('합치기 전 버퍼 정점 수가 한도를 넘었습니다. 면을 더 적게 선택하세요.')
    return full
  })
}

// 개별 원본을 완충한 뒤 합친다. 합친 띠에서는 다른 입력 필지 안쪽도 남기지 않는다.
export function bufferLayer(input:Input,distance:number,merge:boolean,limits:Limits={}){
  if(!validDistance(distance))throw Error('버퍼 거리는 0.1~50,000m로 입력하세요.')
  const {faces,rows}=prepare(input)
  const budget={...webBudget,...limits},append=writerFor(budget)
  const buffer=result('버퍼'),ring=result('바깥 띠')
  let sourceArea=0
  function record(source:Face,full:Face,row_a:number|null){
    const source_m2=source.getArea()
    const attrs={row_a,n_source:merge?faces.length:1,distance_m:distance,segments:bufferSpec.segments,source_m2}
    const total=append(buffer,full,{...attrs,zone:'buffer'})
    const outside=append(ring,OverlayOp.difference(full,source),{...attrs,zone:'ring'})
    if(!outside||Math.abs(total-source_m2-outside)>Math.max(1e-6,total*1e-9))
      throw Error('원본과 바깥 띠의 면적 합계가 버퍼와 일치하지 않아 결과를 폐기했습니다.')
    sourceArea+=source_m2
  }
  if(merge)record(mergeFaces(faces),mergeFaces(expand(faces,distance,budget.vertices)),null)
  else for(const [i,g] of faces.entries())record(g,buffered(g,distance),rows[i])
  return {buffer,ring,sourceArea}
}

function candidates(faces:Face[],limit:number){
  const index=new STRtree()
  faces.forEach((g,i)=>index.insert(g.getEnvelopeInternal(),i))
  let pairs=0
  return (g:Face)=>{
    const hits:number[]=index.query(g.getEnvelopeInternal()).toArray()
    pairs+=hits.length
    if(pairs>limit)throw Error('분석 후보 쌍이 한도를 넘었습니다. 면을 더 적게 선택하세요.')
    return hits.sort((x,y)=>x-y)
  }
}

// 같은 원본을 거리마다 완충한다. 직전 버퍼를 다시 완충하면 둥근 모서리의 근사 오차가 누적된다.
export function distanceBands(source:Input,target:Input,edges:number[],limits:Limits={}){
  if(!validDistances(edges))throw Error('구간 끝 거리를 0.1~50,000m 안에서 작은 값부터 2~5개 입력하세요.')
  const budget={...webBudget,...limits}
  const a=prepare(source),b=prepare(target)
  if(b.faces.length>budget.features)throw Error('대상 필지 수가 한도를 넘었습니다.')
  const bands=result('거리 구간'),append=writerFor(budget)
  const find=candidates(b.faces,budget.pairs)
  const parcels=b.faces.map((face,i)=>({row:b.rows[i],area:face.getArea(),hits:edges.map(()=>0)}))
  const stats:BandStats={checked:b.faces.length,sources:a.faces.length,bands:[],rows:[],overlap:0,multiple:0}
  const base=mergeFaces(a.faces)
  let previous=base
  for(const [j,to] of edges.entries()){
    const from=edges[j-1]??0
    const outer=mergeFaces(expand(a.faces,to,budget.vertices))
    const strip=OverlayOp.difference(outer,previous)
    let count=0,overlap=0
    // 떨어진 사업 구역은 조각별로 후보를 찾고, 같은 대상 행의 면적을 모은 뒤 한 번만 센다.
    for(let k=0;k<strip.getNumGeometries();k++){
      const part=strip.getGeometryN(k)
      for(const i of find(part)){
        const amount=OverlayOp.intersection(part,b.faces[i]).getArea()
        if(!Number.isFinite(amount)||amount<0)throw Error('구간 교차 면적을 확인하세요.')
        if(!amount)continue
        if(!parcels[i].hits[j])count++
        parcels[i].hits[j]+=amount
        overlap+=amount
      }
    }
    const area=append(bands,strip,{from_m:from,to_m:to,parcels:count,overlap_m2:overlap})
    const outside=outer.getArea()-base.getArea()
    if(!area||Math.abs(bands.area-outside)>Math.max(1e-6,outside*1e-9))
      throw Error('구간 면적 합계가 전체 바깥 띠와 일치하지 않습니다. 거리와 경계를 확인하세요.')
    stats.bands.push({from,to,area,count,overlap})
    stats.overlap+=overlap
    previous=outer
  }
  for(const parcel of parcels){
    const total=parcel.hits.reduce((sum,n)=>sum+n,0)
    if(!total)continue
    if(total>parcel.area+Math.max(1e-6,parcel.area*1e-9))throw Error('구간 교차 면적 합계가 필지 면적을 초과합니다.')
    if(parcel.hits.filter(v=>v>0).length>1)stats.multiple++
    stats.rows.push(parcel)
  }
  stats.rows.sort((a,b)=>a.row-b.row)
  return {bands,stats}
}

// 계산한 띠의 곡선 근사 좌표를 그대로 쓰고 필지에 닿을 수 있는 조각만 합친다.
function maskFor(surfaces:Layer['faces'],limit:number){
  const reader=new GeoJSONReader(new GeometryFactory())
  const raw:Face[]=surfaces.flatMap(g=>polygons(g).map(coordinates=>reader.read({type:'Polygon',coordinates})))
  // 전체 구간을 저장할 때는 인접한 띠의 내부 경계를 한 번만 없앤 뒤 조각별로 색인한다.
  const merged=surfaces.length>1?mergeFaces(raw):undefined
  const parts=merged?Array.from({length:merged.getNumGeometries()},(_,i)=>merged.getGeometryN(i) as Face):raw
  const find=candidates(parts,limit)
  return (g:Face)=>{
    const hits=find(g)
    return hits.length?mergeFaces(hits.map(j=>parts[j])):undefined
  }
}

export type ComparisonExport=GroupSave&{target:Layer,bands:Layer}

function checkArea(actual:number,expected:number){
  if(!Number.isFinite(actual)||actual<=0||Math.abs(actual-expected)>Math.max(1e-6,expected*1e-9))
    throw Error('선택한 필지의 면적이 비교표와 다릅니다. 거리 구간을 다시 계산하세요.')
}

export function comparisonLayer({pick,target,bands,clip,labels}:ComparisonExport,limits:Limits={}):Layer{
  verifyComparison(pick)
  const budget={...webBudget,...limits}
  if(!pick.count||pick.count>budget.features||target.xyOnly===false)throw Error('저장할 2차원 필지 수를 확인하세요.')
  const {from,to,all}=pick.groups[0]
  const ranges=bands.rows??[]
  const edges=ranges.map(r=>Number(r.values.to_m))
  const index=edges.indexOf(to)
  if(bands.crs!=='5186'||bands.faces.length!==ranges.length||!validDistances(edges)||
    ranges.some((r,i)=>r.face!==i||r.values.from_m!==(edges[i-1]??0))||
    (all?from!==0||to!==edges.at(-1):index<0||from!==(edges[index-1]??0)))
    throw Error('비교한 거리 구간과 저장할 경계가 다릅니다.')
  if(labels){
    const encoder=new TextEncoder()
    const bytes=pick.groups.reduce((n,g)=>n+encoder.encode(g.value).length*g.count,0)
    if(bytes>webLimit)throw Error('저장할 속성값이 너무 큽니다. 그룹 값을 제외하세요.')
  }
  const mask=maskFor(all?bands.faces:[bands.faces[index]],budget.pairs)
  const items=pick.groups.flatMap(group=>group.rows.map(r=>({group,r,id:originalFace(target.rows,r.row)})))
  const faces=project(target,items.map(item=>item.id))
  const out=result(clip?'선택 그룹 교차 부분':'선택 그룹 전체 필지')
  const append=writerFor(budget)
  if(!clip){
    out.layer.crs=target.crs
    out.layer.wkt=target.wkt
  }
  for(const [i,{group,r,id}] of items.entries()){
    const face=faces[i],zone=mask(face)
    if(!zone)throw Error('거리 구간과 겹치지 않는 필지가 있습니다.')
    checkArea(face.getArea(),r.area)
    const cut=OverlayOp.intersection(face,zone)
    checkArea(cut.getArea(),r.overlap)
    const values:Attributes={group_no:group.slot+1,row_b:r.row,from_m:from,to_m:to,source_m2:r.area,
      overlap_m2:r.overlap,ratio_pct:Math.min(100,100*r.overlap/r.area)}
    if(labels){
      values.group_value=group.value
      values.value_type=group.kind
    }
    if(clip)append(out,cut,values)
    else{
      // 전체 경계는 투영을 왕복하지 않고 원본 좌표를 보존한다.
      out.layer.vertices+=face.getNumPoints()
      if(out.layer.vertices>budget.vertices)throw Error('결과 정점 수가 한도를 넘었습니다.')
      out.layer.rows.push({face:i,values:{...values,area_m2:r.area}})
      out.layer.faces.push(target.faces[id])
    }
  }
  if(out.layer.rows.length!==pick.count)throw Error('선택 필지 수를 확인하세요.')
  return out.layer
}

export function impactedParcels(input:Input,region:Layer,limits:Limits={}){
  const {zone,distance_m}=region.rows?.[0]?.values??{}
  if(region.crs!=='5186'||!region.faces.length||!validDistance(distance_m)||(zone!=='ring'&&zone!=='buffer'))
    throw Error('버퍼를 다시 계산해 영향권을 확인하세요.')
  const budget={...webBudget,...limits},append=writerFor(budget)
  const zoneFor=maskFor(region.faces,budget.pairs)
  const {faces,rows}=prepare(input)
  const covered=result('완전 포함'),partial=result('부분 포함')
  let overlap=0
  for(const [i,g] of faces.entries()){
    const mask=zoneFor(g)
    if(!mask)continue
    const full=RelateOp.covers(mask,g)
    const size=g.getArea()
    const amount=full?size:OverlayOp.intersection(g,mask).getArea()
    if(amount===0)continue
    if(!Number.isFinite(amount)||amount<0||amount>size+Math.max(1e-6,size*1e-9))
      throw Error('필지와 영향권의 교차 면적을 확인하세요.')
    const overlap_m2=Math.min(size,amount)
    append(full?covered:partial,g,{
      row_b:rows[i],zone,distance_m,coverage:full?'covered':'partial',
      overlap_m2,ratio_pct:full?100:Math.min(100,overlap_m2*100/size)
    })
    overlap+=overlap_m2
  }
  return {covered,partial,checked:faces.length,overlap}
}

// 교차는 각 쌍을 유지한다. 자를 때는 해당 A에 닿을 수 있는 B들만 먼저 합친다.
function analyze(left:Input,right:Input,split:boolean,limits:Limits){
  const budget={...webBudget,...limits}
  const a=prepare(left),b=prepare(right)
  const find=candidates(b.faces,budget.pairs)
  const inside=result(split?'잘라내기':'교차 영역'),outside=result('차집합')
  let inputArea=0
  const append=writerFor(budget)
  for(const [i,g] of a.faces.entries()){
    const hits=find(g)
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
    const mask=mergeFaces(hits.map(j=>b.faces[j]))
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

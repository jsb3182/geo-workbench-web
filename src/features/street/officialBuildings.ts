import STRtree from 'jsts/org/locationtech/jts/index/strtree/STRtree.js'
import GeoJSONReader from 'jsts/org/locationtech/jts/io/GeoJSONReader.js'
import GeometryFactory from 'jsts/org/locationtech/jts/geom/GeometryFactory.js'
import IsValidOp from 'jsts/org/locationtech/jts/operation/valid/IsValidOp.js'
import OverlayOp from 'jsts/org/locationtech/jts/operation/overlay/snap/SnapIfNeededOverlayOp.js'
import type Geometry from 'jsts/org/locationtech/jts/geom/Geometry.js'
import type {XY} from '../../core/geo'
import {half} from '../flood/floodModel'
import type {Building} from './streetData'

const maxFaces=999,maxVertices=30000
const invalid=()=>Error('건물의 도형 또는 교차 범위를 확인하세요.')

// 거리 보기와 같은 EPSG:5186의 중심 기준 미터 좌표를 쓴다. 고리들을 나눠 읽으면 안뜰이 건물이 된다.
function prepare(rows:Building[],reader:GeoJSONReader){
  let vertices=0
  const faces=rows.map(({rings})=>{
    if(!rings.length||rings.length>40)throw invalid()
    let count=0
    const coordinates=rings.map(ring=>{
      const length=ring.length+1
      if(length<4||length>1200||(vertices+=length)>maxVertices)throw invalid()
      count+=length
      if(ring.some(([x,y])=>!Number.isFinite(x)||!Number.isFinite(y)||Math.abs(x)>=1100||Math.abs(y)>=1100))throw invalid()
      return [...ring,ring[0]]
    })
    const geometry:Geometry=reader.read({type:'Polygon',coordinates})
    const area=geometry.getArea()
    if(!Number.isFinite(area)||area<=0||!IsValidOp.isValid(geometry))throw invalid()
    return {geometry,area,count,box:geometry.getEnvelopeInternal()}
  })
  return {faces,vertices}
}

function measurements(row:Building,integrated:boolean){
  const floors=row.floors&&Number.isInteger(row.floors)&&row.floors>0&&row.floors<=200?row.floors:null
  const height=integrated&&row.registered&&row.height&&row.height>=.5&&row.height<=1000?row.height:null
  const heightSource:Building['heightSource']=height?'record':floors?'floors':'assumed'
  return {height:height??(floors?floors*3.2:6),floors,heightSource,registered:height!==null}
}

// 양방향 보완에서 같은 면적비·중복·정점 제한을 적용하고 출처에 따른 속성 처리는 분리한다.
export function matchBuildings(base:Building[],supplement:Building[],
  update:(current:Building,row:Building)=>Building,add:(row:Building,rings:XY[][])=>Building|undefined):Building[]{
  if(!supplement.length||base.length>maxFaces||supplement.length>maxFaces)return base
  try{
    const reader=new GeoJSONReader(new GeometryFactory())
    const scene:Geometry=reader.read({type:'Polygon',coordinates:[[
      [-half,-half],[half,-half],[half,half],[-half,half],[-half,-half]
    ]]})
    const existing=prepare(base,reader),extra=prepare(supplement,reader)
    const all=[...existing.faces,...extra.faces],index=new STRtree()
    all.forEach((f,i)=>index.insert(f.box,i))
    // 밀집 지역에서 경계상자 후보 수와 겹치는 도형의 복잡도를 함께 제한한다.
    let comparisons=0,work=0
    function areaOf(a:Geometry,b:Geometry){
      const area=OverlayOp.intersection(a,b).getArea()
      if(!Number.isFinite(area)||area<0)throw invalid()
      return area
    }
    const overlaps=new Uint16Array(all.length),conflicts=new Set<number>()
    const matches=new Map<number,number>()
    for(let i=base.length;i<all.length;i++){
      const a=all[i],hits:number[]=index.query(a.box).toArray()
      for(const j of hits){
        if(j>=i)continue
        const b=all[j]
        if(++comparisons>12000||(work+=a.count*b.count)>3000000)throw invalid()
        const common=areaOf(a.geometry,b.geometry)
        if(!common)continue
        if(j>=base.length){conflicts.add(i);conflicts.add(j);continue}
        // 작은 교차도 모호성 검사에 센다. 면적비가 가장 큰 한 동으로 임의 배정하지 않는다.
        overlaps[i]++;overlaps[j]++
        if(common/(a.area+b.area-common)>=.7)matches.set(i,j)
      }
    }
    const result=base.slice()
    let vertices=existing.vertices
    for(let i=base.length;i<all.length;i++){
      if(conflicts.has(i))continue
      const row=supplement[i-base.length]
      const j=matches.get(i)
      if(j!==undefined&&overlaps[i]===1&&overlaps[j]===1){
        result[j]=update(base[j],row)
      }else if(!overlaps[i]&&result.length<maxFaces&&vertices+all[i].count<=maxVertices){
        if(!areaOf(scene,all[i].geometry))continue
        const rings=row.rings.map(r=>r.map(([x,y]):XY=>[x,y]))
        const fresh=add(row,rings)
        if(!fresh)continue
        vertices+=all[i].count
        result.push(fresh)
      }
    }
    return result
  }catch{
    // 한 도형이라도 연산에 실패하면 일대일 여부를 보장할 수 없어 전체 원본으로 복귀한다.
    return base
  }
}

export function enrichBuildings(base:Building[],official:Building[],integrated:boolean):Building[]{
  const source=integrated?'integrated':'address'
  return matchBuildings(base,official,(current,row)=>{
    const info=measurements(row,integrated)
    if(current.registered||current.heightSource==='record'||info.heightSource==='assumed')return current
    if((current.floors||current.heightSource==='floors')&&!info.registered)return current
    return {...current,...info,floors:info.floors??current.floors,official:source}
  },(row,rings)=>{
    // 건물명·주소·대장 속성을 복사하지 않고 도형과 화면에 필요한 수치만 남긴다.
    return {rings,...measurements(row,integrated),name:'국토부 건물',footprint:source,official:source}
  })
}

import type {MultiPolygon,Polygon} from 'geojson'
import GeometryFactory from 'jsts/org/locationtech/jts/geom/GeometryFactory.js'
import GeoJSONReader from 'jsts/org/locationtech/jts/io/GeoJSONReader.js'
import IsValidOp from 'jsts/org/locationtech/jts/operation/valid/IsValidOp.js'
import InteriorPointArea from 'jsts/org/locationtech/jts/algorithm/InteriorPointArea.js'

type Bounds=[number,number,number,number]
export type RoomKind='일반실'|'통로'|'층간 이동'|'공용 공간'
export type IndoorRoom={
  name:string,kind:RoomKind,geometry:Polygon|MultiPolygon,bounds:Bounds,anchor:[number,number]
}
export type IndoorFloor={level:number,title:string,rooms:IndoorRoom[],bounds:Bounds}
const reader=new GeoJSONReader(new GeometryFactory())
const empty=():Bounds=>[Infinity,Infinity,-Infinity,-Infinity]
function extend(b:Bounds,x:number,y:number){
  b[0]=Math.min(x,b[0]);b[1]=Math.min(y,b[1])
  b[2]=Math.max(x,b[2]);b[3]=Math.max(y,b[3])
}
function object(v:unknown):v is Record<string,unknown>{
  return v!==null&&typeof v==='object'&&!Array.isArray(v)
}
function label(s:unknown){
  return typeof s==='string'?s.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'').trim().slice(0,64):''
}
function category(p:Record<string,unknown>):RoomKind{
  if(p.indoor==='stairs'||p.indoor==='elevator'||p.highway==='steps'||p.highway==='elevator')return '층간 이동'
  if(p.indoor==='corridor')return '통로'
  return p.indoor==='room'?'일반실':'공용 공간'
}
function title(level:number){
  if(!Number.isInteger(level))return '레벨 '+level
  return level<0?'지하 '+-level+'층':(level+1)+'층'
}

export function readIndoor(input:unknown):IndoorFloor[]{
  if(!object(input)||input.type!=='FeatureCollection'||!Array.isArray(input.features)||
    !input.features.length||input.features.length>1000)
    throw Error('면 구역 1~1,000개가 담긴 GeoJSON FeatureCollection을 선택하세요.')
  if(input.crs!=null){
    const ref=object(input.crs)&&object(input.crs.properties)&&input.crs.properties.name
    if(typeof ref!=='string'||!/^(?:EPSG:4326|urn:ogc:def:crs:(?:OGC:1.3:CRS84|EPSG::4326))$/i.test(ref))
      throw Error('WGS84 경도·위도(EPSG:4326)로 변환한 파일을 선택하세요.')
  }
  const floors=new Map<number,IndoorFloor>()
  let total=0
  for(const [index,f] of input.features.entries()){
    const invalid=()=>Error((index+1)+'번 구역의 닫힌 면과 WGS84 경도·위도를 확인하세요.')
    if(!object(f)||f.type!=='Feature'||!object(f.geometry)||!object(f.properties))throw invalid()
    const p=f.properties
    const level=typeof p.level==='string'&&/^-?\d+(?:\.\d+)?$/.test(p.level.trim())?Number(p.level):p.level
    if(typeof level!=='number'||!Number.isFinite(level)||level< -100||level>500)
      throw Error((index+1)+'번 구역의 level에 층 번호 하나를 입력하세요. 지상 첫 층은 0입니다.')
    let floor=floors.get(level)
    if(!floor){
      if(floors.size>=80)throw Error('한 번에 80개 층까지 열 수 있습니다.')
      floor={level,title:'',rooms:[],bounds:empty()}
      floors.set(level,floor)
    }
    const name=label(p['level:ref']??p.level_name)
    if(name&&floor.title&&name!==floor.title)throw Error('같은 level에 서로 다른 층 이름이 지정돼 있습니다.')
    if(name)floor.title=name
    const {type,coordinates}=f.geometry
    if(type!=='Polygon'&&type!=='MultiPolygon')throw Error('실내 구역은 Polygon 또는 MultiPolygon으로 저장하세요.')
    const parts=type==='Polygon'?[coordinates]:coordinates
    if(!Array.isArray(parts)||!parts.length)throw invalid()
    const bounds=empty()
    let vertices=0
    const polygons=parts.map(part=>{
      if(!Array.isArray(part)||!part.length)throw invalid()
      return part.map(ring=>{
        if(!Array.isArray(ring)||ring.length<4)throw invalid()
        total+=ring.length
        vertices+=ring.length
        if(total>50000||vertices>2000)throw Error('정점은 구역당 2,000개, 전체 5만 개까지 지원합니다.')
        const points=ring.map(pt=>{
          if(!Array.isArray(pt)||pt.length<2||pt.length>3||!pt.every(Number.isFinite)||
            Math.abs(pt[0])>180||Math.abs(pt[1])>85)throw invalid()
          extend(bounds,pt[0],pt[1])
          return [pt[0],pt[1]]
        })
        const end=points[points.length-1]
        if(points[0][0]!==end[0]||points[0][1]!==end[1])throw invalid()
        return points
      })
    })
    const geometry=type==='Polygon'?{type,coordinates:polygons[0]} as Polygon:{type,coordinates:polygons} as MultiPolygon
    // 외부 속성과 식별자를 복사하지 않고 검증된 면과 표시에 필요한 값만 남긴다.
    try{
      const face=reader.read(geometry)
      if(!IsValidOp.isValid(face)||!(face.getArea()>0))throw invalid()
      const {x,y}=InteriorPointArea.getInteriorPoint(face)
      if(!Number.isFinite(x+y))throw invalid()
      floor.rooms.push({kind:category(p),name:label(p.name)||'구역 '+(index+1),bounds,geometry,anchor:[x,y]})
    }catch{throw invalid()}
    extend(floor.bounds,bounds[0],bounds[1])
    extend(floor.bounds,bounds[2],bounds[3])
    if(floor.bounds[2]-floor.bounds[0]>.2||floor.bounds[3]-floor.bounds[1]>.2)
      throw Error('실내지도의 범위가 너무 넓습니다. 한 시설의 도면을 선택하세요.')
  }
  for(const floor of floors.values())if(!floor.title)floor.title=title(floor.level)
  return [...floors.values()].sort((a,b)=>a.level-b.level)
}

export async function readIndoorFile(file:File){
  if(!/\.(geojson|json)$/i.test(file.name)||!file.size||file.size>2*1024*1024)
    throw Error('2MB 이내의 GeoJSON 파일을 선택하세요.')
  let data:unknown
  try{data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()))}
  catch{throw Error('UTF-8 형식의 GeoJSON 파일을 확인하세요.')}
  return readIndoor(data)
}

// 합성 문화시설은 실제 건물과 무관하며 파일과 같은 검사·렌더링 과정을 쓴다.
export function indoorExample(){
  const features:unknown[]=[]
  for(const level of [-1,0,1]){
    function room(name:string,indoor:string,x:number,y:number,w:number,h:number){
      const ring=[[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]].map(([a,b])=>[a/111320,b/111320])
      features.push({type:'Feature',properties:{name,indoor,level},geometry:{type:'Polygon',coordinates:[ring]}})
    }
    const labels=level<0?['공방','음악실','연습실','소극장']:level===0?['어린이실','전시실','카페','안내실']:['자료실','열람실','강의실','동아리실']
    room(labels[0],'room',0,16,18,12)
    room(labels[1],'room',18,16,28,12)
    room('계단','stairs',46,16,10,12)
    room('중앙 통로','corridor',0,10,56,6)
    room(labels[2],'room',0,0,18,10)
    room(level===0?'로비':'휴게실','area',18,0,20,10)
    room(labels[3],'room',38,0,18,10)
  }
  return readIndoor({type:'FeatureCollection',features})
}

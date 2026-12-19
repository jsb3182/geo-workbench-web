import type {Feature,Polygon} from 'geojson'
import type {XY} from '../../core/geo'
import {half,side} from '../flood/floodModel'
import {toBuildings,type Building} from './streetData'

const invalid=()=>Error('전국 건물의 형식, 범위 또는 복잡도를 확인하세요.')
type Bounds={west:number,east:number,south:number,north:number}

function extent(points:XY[]):Bounds{
  if(points.length!==(side+1)**2)throw invalid()
  const [lon,lat]=points[(points.length-1)/2]
  if(!(lon>=124&&lon<=132.5&&lat>=32&&lat<=40))throw invalid()
  let west=lon,east=lon,south=lat,north=lat
  for(const [x,y] of points){
    if(!Number.isFinite(x)||!Number.isFinite(y)||Math.abs(x-lon)>.003||Math.abs(y-lat)>.003)throw invalid()
    west=Math.min(west,x);east=Math.max(east,x);south=Math.min(south,y);north=Math.max(north,y)
  }
  return {west:west*1e6,east:east*1e6,south:south*1e6,north:north*1e6}
}

// 원본 정수 좌표에서 먼저 걸러 타일 전체의 좌표계를 변환하지 않는다.
function bounds(ring:unknown):Bounds{
  if(!Array.isArray(ring)||ring.length<8||ring.length>2400||ring.length%2||
    ring[0]!==ring.at(-2)||ring[1]!==ring.at(-1))throw invalid()
  let west=Infinity,east=-Infinity,south=Infinity,north=-Infinity,area=0
  for(let i=0;i<ring.length;i+=2){
    const x=ring[i],y=ring[i+1]
    if(!Number.isInteger(x)||!Number.isInteger(y)||x<124e6||x>132.5e6||y<32e6||y>40e6)throw invalid()
    if(i)area+=(ring[i-2]-ring[0])*(y-ring[1])-(x-ring[0])*(ring[i-1]-ring[1])
    west=Math.min(west,x);east=Math.max(east,x);south=Math.min(south,y);north=Math.max(north,y)
  }
  if(!area||east-west>9000||north-south>8000)throw invalid()
  return {west,east,south,north}
}

// 사각형과 변의 분리축 검사 뒤, 구역 전체를 감싼 건물은 중심의 안팎으로 판정한다.
function intersects({rings}:Building){
  let inside=false
  for(const ring of rings){
    let [u,v]=ring[ring.length-1]
    for(const [x,y] of ring){
      if(Math.min(u,x)<=half&&Math.max(u,x)>=-half&&Math.min(v,y)<=half&&Math.max(v,y)>=-half&&
        Math.abs(u*y-v*x)<=half*(Math.abs(x-u)+Math.abs(y-v)))return true
      if((v>0)!==(y>0)&&x>y*(u-x)/(v-y))inside=!inside
      u=x;v=y
    }
  }
  return inside
}

const footprints=[
  {footprint:'osm',name:'OSM 건물'},
  {footprint:'eastAsia',name:'동아시아 공개 건물'},
  {footprint:'overture',name:'Overture 건물'},
] as const
type Face=Feature<Polygon,{bld_nm:string,height:number,grnd_flr:number,footprint:NonNullable<Building['footprint']>,estimate:number}>

type PublicRow=[id:number,height:number,floors:number,rings:number[][],source?:number,estimate?:number]
export type BuildingEntry={row:PublicRow,box:Bounds,count:number}
type Visit=(entry:BuildingEntry)=>void

// 색인에 넣기 전에 조회 범위 밖의 행까지 동일한 규칙으로 검사한다.
export function scanBuildingTile(key:string,rows:unknown,version:number,visit:Visit){
  if(version!==1&&version!==2)throw invalid()
  const [x,y]=key.split('-').map(Number)
  if(!Array.isArray(rows)||rows.length>750000)throw invalid()
  let tileVertices=0
  for(const row of rows){
    if(!Array.isArray(row)||row.length!==(version===1?4:6))throw invalid()
    const [id,height,floors,rings]=row
    const source=version===1?0:row[4],estimate=version===1?0:row[5]
    if(!Number.isInteger(source)||source<0||source>=footprints.length||!Number.isFinite(estimate)||
      (estimate!==0&&(height!==0||floors!==0||estimate<2||estimate>300||!Number.isInteger(estimate*10))))throw invalid()
    if(!Number.isSafeInteger(id)||id<1||!Number.isFinite(height)||(height!==0&&(height<.5||height>1000))||
      !Number.isInteger(floors)||floors<0||floors>200||!Array.isArray(rings)||!rings.length||rings.length>40)throw invalid()
    const b=bounds(rings[0])
    let count=rings[0].length/2
    for(let i=1;i<rings.length;i++){
      const h=bounds(rings[i])
      if(h.west<b.west||h.east>b.east||h.south<b.south||h.north>b.north)throw invalid()
      count+=rings[i].length/2
    }
    if(count>30000||(tileVertices+=count)>3600000||b.east<x*1e5||b.west>=(x+1)*1e5||
      b.north<y*1e5||b.south>=(y+1)*1e5)throw invalid()
    visit({row:row as PublicRow,box:b,count})
  }
}

export async function selectBuildings(center:XY,box:Bounds,tiles:Record<string,string>,scan:(key:string,visit:Visit)=>Promise<void>){
  const seen=new Map<number,string>(),faces:Face[]=[]
  let vertices=0
  function accept({row,box:b,count}:BuildingEntry){
    const [id,height,floors,rings,source=0,estimate=0]=row
    if(b.east<box.west||b.west>box.east||b.north<box.south||b.south>box.north)return
    const signature=JSON.stringify(row)
    if(seen.has(id)){
      if(seen.get(id)!==signature)throw invalid()
      return
    }
    if(faces.length>=999||(vertices+=count)>30000)throw invalid()
    seen.set(id,signature)
    const coordinates=rings.map((ring:number[])=>{
      const points:XY[]=[]
      for(let i=0;i<ring.length;i+=2)points.push([ring[i]/1e6,ring[i+1]/1e6])
      return points
    })
    const {footprint,name}=footprints[source]
    faces.push({type:'Feature',geometry:{type:'Polygon',coordinates},
      properties:{bld_nm:name,height,grnd_flr:floors,footprint,estimate}})
  }
  // 경계에서는 최대 네 칸만 순서대로 읽어 압축 해제한 원본을 동시에 붙들지 않는다.
  for(let x=Math.floor(box.west/1e5);x<=Math.floor(box.east/1e5);x++){
    for(let y=Math.floor(box.south/1e5);y<=Math.floor(box.north/1e5);y++){
      const key=x+'-'+y
      if(Object.hasOwn(tiles,key))await scan(key,accept)
    }
  }
  if(!faces.length)return []
  // 각 입력은 단일 폴리곤이다. 교차 검사로 일부가 빠지기 전에 외곽과 높이의 출처를 붙인다.
  return toBuildings(faces,center,'LT_C_BLDGINFO','online').map((b,i):Building=>{
    const {footprint,estimate}=faces[i].properties
    const heightSource=b.registered?'record':b.floors?'floors':estimate?'satellite':'assumed'
    return {...b,footprint,heightSource,height:b.height??(estimate||6)}
  }).filter(intersects)
}

export async function nationalBuildings(points:XY[],tiles:Record<string,string>,load:(key:string)=>Promise<unknown>,version=1):Promise<Building[]>{
  if(version!==1&&version!==2)throw invalid()
  const box=extent(points)
  return selectBuildings(points[(points.length-1)/2],box,tiles,async(key,visit)=>{
    scanBuildingTile(key,await load(key),version,visit)
  })
}

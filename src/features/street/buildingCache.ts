import type {Feature,MultiPolygon,Polygon} from 'geojson'
import type {XY} from '../../core/geo'
import {textureGrid} from './streetGround'
import {streetBox,toBuildings,type Building} from './streetData'

type Tile={x:number,y:number,png:string}
export type BuildingCache={center:XY,buildings:Building[],tiles:Tile[],created:string}
type Face=Feature<Polygon|MultiPolygon>
const invalid=()=>Error('통합건물 캐시의 형식과 범위를 확인하세요.')
class TileError extends Error{}
const badTile=()=>new TileError('통합건물 캐시의 타일 위치와 이미지 형식을 확인하세요.')

// 이미지 디코딩 전에 크기와 청크 경계를 확인한다. 다중 프레임과 압축 메타데이터는 허용하지 않는다.
function checkPng(png:string){
  if(typeof png!=='string'||png.length>699052||!png.startsWith('iVBORw0KGgo'))throw badTile()
  let raw:string
  try{raw=atob(png)}catch{throw badTile()}
  if(raw.length>512*1024||raw.length<57||btoa(raw)!==png)throw badTile()
  // 전체 타일을 바이트 배열로 복사하지 않고 필요한 헤더만 읽는다.
  const word=(i:number)=>raw.charCodeAt(i)*0x1000000+(raw.charCodeAt(i+1)<<16)+(raw.charCodeAt(i+2)<<8)+raw.charCodeAt(i+3)
  if(word(8)!==13||raw.slice(12,16)!=='IHDR'||word(16)!==256||word(20)!==256||
    raw.charCodeAt(26)!==0||raw.charCodeAt(27)!==0||raw.charCodeAt(28)>1)throw badTile()
  let pos=33,pixels=false,count=0
  while(pos+12<=raw.length&&++count<=2048){
    const size=word(pos),type=raw.slice(pos+4,pos+8)
    pos+=12+size
    if(type==='IEND'&&!size&&pixels&&pos===raw.length)return
    if(['IHDR','IEND','acTL','fcTL','fdAT','iCCP','zTXt','iTXt'].includes(type))throw badTile()
    if(type==='IDAT'&&size)pixels=true
  }
  throw badTile()
}

// 320m 화면의 경위도 경계에 걸친 18단계 XYZ 타일만 한 번씩 받아야 한다.
function readTiles(tiles:Tile[],[west,south,east,north]:number[]){
  if(!Array.isArray(tiles)||!tiles.length||tiles.length>25)throw badTile()
  const col=(lon:number)=>Math.floor((lon+180)*262144/360)
  const row=(lat:number)=>Math.floor((1-Math.asinh(Math.tan(lat*Math.PI/180))/Math.PI)*131072)
  const pending=new Set<string>()
  for(let x=col(west);x<=col(east);x++)for(let y=row(north);y<=row(south);y++)pending.add(x+','+y)
  if(tiles.length!==pending.size)throw badTile()
  return tiles.map(t=>{
    if(!Number.isInteger(t?.x)||!Number.isInteger(t?.y)||!pending.delete(t.x+','+t.y))throw badTile()
    checkPng(t.png)
    return {x:t.x,y:t.y,png:t.png}
  })
}

function readFace(f:Face,[west,south,east,north]:number[]):Face{
  const g=f?.geometry
  if(f?.type!=='Feature'||(g?.type!=='Polygon'&&g?.type!=='MultiPolygon'))throw invalid()
  const parts=g.type==='Polygon'?[g.coordinates]:g.coordinates
  if(!Array.isArray(parts)||!parts.length||parts.length>650)throw invalid()
  let overlaps=false
  for(const part of parts){
    if(!Array.isArray(part)||!part.length||part.length>40)throw invalid()
    for(const ring of part){
      if(!Array.isArray(ring)||ring.length<4||ring.length>1200)throw invalid()
      let area=0,left=180,right=-180,top=-90,bottom=90
      for(const [i,point] of ring.entries()){
        if(!Array.isArray(point)||point.length!==2||!point.every(Number.isFinite))throw invalid()
        const [x,y]=point
        if(Math.abs(x)>180||Math.abs(y)>90)throw invalid()
        if(i)area+=(ring[i-1][0]-west)*(y-south)-(x-west)*(ring[i-1][1]-south)
        left=Math.min(left,x);right=Math.max(right,x);top=Math.max(top,y);bottom=Math.min(bottom,y)
      }
      if(!area)throw invalid()
      if(ring===part[0]&&left<=east&&right>=west&&top>=south&&bottom<=north)overlaps=true
    }
  }
  if(!overlaps)throw invalid()
  const {height,grnd_flr,ugrnd_flr,usability}=f.properties??{}
  return {type:'Feature',geometry:g,properties:{height,grnd_flr,ugrnd_flr,usability}}
}

// 모든 타일이 디코딩된 후에만 이전 장면을 새 장면으로 교체한다.
export async function cacheCanvas(tiles:Tile[],points:XY[]){
  const {left,top,cols,rows}=textureGrid(points)
  const canvas=document.createElement('canvas')
  canvas.width=cols*256;canvas.height=rows*256
  const ctx=canvas.getContext('2d')!
  ctx.fillStyle='#f1f3ec'
  ctx.fillRect(0,0,canvas.width,canvas.height)
  for(const {x,y,png} of tiles){
    const bytes=Uint8Array.from(atob(png),s=>s.charCodeAt(0))
    const tile=await createImageBitmap(new Blob([bytes],{type:'image/png'})).catch(()=>{throw badTile()})
    try{ctx.drawImage(tile,(x-left)*256,(y-top)*256)}finally{tile.close()}
  }
  return canvas
}

export async function readBuildingCache(file:File):Promise<BuildingCache>{
  if(!/\.geojson$/i.test(file.name)||!file.size||file.size>5*1024*1024)
    throw Error('5MB 이내의 통합건물 GeoJSON 파일을 선택하세요.')
  try{
    const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()))
    if(data?.type!=='FeatureCollection'||data.workbench?.version!==1||
      !Array.isArray(data.features)||!data.features.length||data.features.length>=650)throw invalid()
    if(data.crs!=null&&!/^(?:EPSG:4326|urn:ogc:def:crs:(?:OGC:1.3:CRS84|EPSG::4326))$/i.test(data.crs?.properties?.name))throw invalid()
    const {center,created,tiles}=data.workbench
    if(!Array.isArray(center)||center.length!==2||!center.every(Number.isFinite)||
      typeof created!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?(?:Z|\+00:00)$/.test(created)||
      new Date(created).toISOString().slice(0,19)!==created.slice(0,19))throw invalid()
    const point:XY=[center[0],center[1]]
    const bounds=streetBox(point).slice(4,-1).split(',').map(Number)
    const images=readTiles(tiles,bounds)
    const faces=data.features.map((f:Face)=>readFace(f,bounds))
    const buildings=toBuildings(faces,point,'LT_C_BLDGINFO')
    return {center:point,buildings,tiles:images,created}
  }catch(e){
    if(e instanceof TileError)throw e
    throw invalid()
  }
}

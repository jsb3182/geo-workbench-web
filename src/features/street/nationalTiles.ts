import type {XY} from '../../core/geo'
import {createSurface,frame,limit} from '../terrain/terrain'
import type {Building} from './streetData'
import {nationalBuildings} from './nationalBuildings'

const MB=1024**2
type Layer='terrain'|'buildings'
type National={version:string,heights:Float64Array,built:string,buildings:Building[],buildError?:boolean}

function check(ok:unknown):asserts ok{
  if(!ok)throw Error('전국 지형 자료의 형식 또는 무결성을 확인할 수 없습니다.')
}
function object(value:unknown):value is Record<string,unknown>{
  return !!value&&typeof value==='object'&&!Array.isArray(value)
}
const hash=(value:unknown)=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value)
const json=(data:Uint8Array):unknown=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(data))

// 응답과 압축을 푼 바이트를 별도로 제한한다. 길이 헤더가 없어도 초과 즉시 중단한다.
async function bounded(stream:ReadableStream<Uint8Array>,limit:number,signal:AbortSignal){
  const reader=stream.getReader(),parts:Uint8Array[]=[]
  let size=0
  const cancel=()=>{void reader.cancel().catch(()=>{})}
  signal.addEventListener('abort',cancel,{once:true})
  try{
    signal.throwIfAborted()
    for(;;){
      const part=await reader.read()
      signal.throwIfAborted()
      if(part.done)break
      size+=part.value.byteLength
      check(size<=limit)
      if(part.value.byteLength)parts.push(part.value)
    }
    check(size>0)
    const data=new Uint8Array(size)
    let offset=0
    for(const part of parts){
      data.set(part,offset)
      offset+=part.byteLength
    }
    return data
  }catch(error){
    cancel()
    throw error
  }finally{
    signal.removeEventListener('abort',cancel)
  }
}

async function file(path:string,signal:AbortSignal,limit:number,sha?:unknown,rawLimit?:number){
  signal.throwIfAborted()
  if(path!=='index.json')check(hash(sha))
  const timed=AbortSignal.any([signal,AbortSignal.timeout(20000)])
  // 번들 작업자에서는 상대 경로가 /assets 아래로 풀리므로 같은 출처의 루트를 쓴다.
  const root=typeof document==='undefined'&&typeof location!=='undefined'?'/korea/':'./korea/'
  const response=await fetch(root+path,{mode:'same-origin',credentials:'omit',referrerPolicy:'no-referrer',
    redirect:'error',signal:timed,cache:'no-cache'})
  if(response.status!==200||response.redirected||!response.body||Number(response.headers.get('content-length'))>limit){
    void response.body?.cancel().catch(()=>{})
    throw Error('전국 자료를 받을 수 없습니다.')
  }
  const data=await bounded(response.body,limit,timed)
  if(sha){
    const digest=await crypto.subtle.digest('SHA-256',data)
    timed.throwIfAborted()
    check(Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')===sha)
  }
  if(!rawLimit)return data
  const stream=new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))
  return bounded(stream,rawLimit,timed)
}

async function metadata(signal:AbortSignal){
  const meta=json(await file('index.json',signal,1024))
  check(object(meta)&&meta.version===1&&typeof meta.built==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(meta.built)&&
    new Date(meta.built).toISOString().startsWith(meta.built))
  return {built:meta.built,terrain:meta.terrain,buildings:meta.buildings,overview:meta.overview}
}

async function index(layer:Layer,sha:unknown,signal:AbortSignal){
  const data=json(await file(layer+'/index.json',signal,MB,sha))
  check(object(data)&&object(data.tiles)&&(data.version===1||(layer==='buildings'&&data.version===2)))
  if(data.version===2){
    check(typeof data.release==='string'&&/^20\d\d-\d\d-\d\d\.\d{1,2}$/.test(data.release))
    for(const [group,labels] of [[data.heights,['record','floors','satellite','assumed']],
      [data.footprints,['osm','eastAsia','overture']]] as const){
      check(object(group))
      let total=0
      for(const label of labels){
        const n=group[label]
        check(typeof n==='number'&&Number.isSafeInteger(n)&&n>=0)
        total+=n
      }
      check(total===data.count)
    }
  }
  const entries=Object.entries(data.tiles),scale=layer==='terrain'?4:10
  if(layer==='terrain')check(entries.length===1088)
  else check(entries.length>0&&entries.length<=6800&&typeof data.count==='number'&&Number.isSafeInteger(data.count)&&
    data.count>=10000&&typeof data.skipped==='number'&&Number.isSafeInteger(data.skipped)&&data.skipped>=0)
  for(const [key,value] of entries){
    const [x,y]=key.split('-').map(Number)
    check(Number.isInteger(x)&&Number.isInteger(y)&&key===x+'-'+y&&hash(value)&&
      x>=124*scale&&x<132.5*scale&&y>=32*scale&&y<40*scale)
  }
  return {tiles:data.tiles as Record<string,string>,version:data.version}
}

// 지형은 북쪽부터 한 행씩, 첫 열의 절대 높이와 이후 열의 차분을 16비트로 저장한다.
function heights(data:Uint8Array,detail:boolean){
  const size=detail?901*901:850*800
  check(data.byteLength===size*2)
  const view=new DataView(data.buffer,data.byteOffset,data.byteLength),out=new Int16Array(size)
  for(let i=0;i<size;i++){
    out[i]=view.getInt16(2*i,true)+(detail&&i%901?out[i-1]:0)
  }
  return out
}

export async function overview(signal:AbortSignal):Promise<Int16Array>{
  try{
    const meta=await metadata(signal)
    return heights(await file('overview.bin',signal,2*MB,meta.overview,850*800*2),false)
  }catch{
    signal.throwIfAborted()
    throw Error('전국 지형 축소판을 불러올 수 없습니다. 잠시 후 다시 시도하세요.')
  }
}

const key=([x,y]:XY)=>Math.floor(x*4)+'-'+Math.floor(y*4)
function interpolate(tile:Int16Array,[x,y]:XY,landOnly=false){
  // 타일마다 남쪽·동쪽 경계가 한 줄씩 겹친다. 끝점은 마지막 칸의 가중치 1로 읽는다.
  const col=(x*4-Math.floor(x*4))*900,row=(Math.floor(y*4)+1-y*4)*900
  const i=Math.min(899,Math.floor(col)),j=Math.min(899,Math.floor(row))
  const u=col-i,v=row-j,k=j*901+i
  const a=tile[k],b=tile[k+1],c=tile[k+901],d=tile[k+902]
  if(landOnly){
    if(a<=0&&u<1&&v<1||b<=0&&u>0&&v<1||c<=0&&u<1&&v>0||d<=0&&u>0&&v>0)return NaN
  }
  check((landOnly||Math.min(a,b,c,d)>-32768)&&Math.max(a,b,c,d)<=4000)
  return Math.max(0,(a*(1-u)+b*u)*(1-v)+(c*(1-u)+d*u)*v)
}

export async function buildingIndex(signal:AbortSignal,sha?:unknown){
  const buildingHash=sha===undefined?(await metadata(signal)).buildings:sha
  return index('buildings',buildingHash,signal)
}

export async function buildingTile(tiles:Record<string,string>,key:string,signal:AbortSignal){
  check(/^\d{4}-\d{3}$/.test(key)&&Object.hasOwn(tiles,key))
  const bytes=await file('buildings/'+key+'.bin',signal,24*MB,tiles[key],64*MB)
  return {rows:json(bytes),bytes:bytes.byteLength}
}

export async function publicBuildings(points:XY[],signal:AbortSignal,sha?:unknown){
  const {tiles,version}=await buildingIndex(signal,sha)
  const buildings=await nationalBuildings(points,tiles,async k=>(await buildingTile(tiles,k,signal)).rows,version)
  signal.throwIfAborted()
  return buildings
}

async function terrainTiles(points:XY[],sha:unknown,signal:AbortSignal){
  const {tiles}=await index('terrain',sha,signal)
  const keys=[...new Set(points.map(key))]
  check(keys.length>0&&keys.length<=4)
  return new Map(await Promise.all(keys.map(async k=>{
    const raw=await file('terrain/'+k+'.bin',signal,2*MB,tiles[k],901*901*2)
    return [k,heights(raw,true)] as const
  })))
}

// 최대 폭 12km와 한 칸의 여백은 국내 모든 위도에서 타일 두 장의 폭보다 작다.
export async function terrainSurface(center:XY,signal:AbortSignal){
  const {point}=frame(center)
  const r=limit+1,corners:XY[]=[]
  for(const x of [-r,r])for(const y of [-r,r]){
    const [lon,lat]=point(x,y)
    corners.push([Math.max(124,Math.min(132.5-1e-8,lon)),Math.max(32,Math.min(40-1e-8,lat))])
  }
  const meta=await metadata(signal)
  const loaded=await terrainTiles(corners,meta.terrain,signal)
  signal.throwIfAborted()
  const surface=createSurface(center,p=>{
    const tile=loaded.get(key(p))
    return tile?interpolate(tile,p,true):NaN
  })
  return {surface,built:meta.built,version:String(meta.terrain)}
}

export async function nationalTiles(points:XY[],signal:AbortSignal,mode?:'detail'|'bare'):Promise<National>{
  let version=''
  let built:string,buildingHash:unknown,ground:Float64Array
  try{
    check(points.length===6561)
    const [lon,lat]=points[3280]
    check(points.every(([x,y])=>x>=124&&x<132.5&&y>=32&&y<40&&Math.abs(x-lon)<.004&&Math.abs(y-lat)<.004))
    const meta=await metadata(signal)
    built=meta.built
    version=String(meta.terrain)+(mode==='detail'?' / '+String(meta.buildings):'')
    buildingHash=meta.buildings
    const loaded=await terrainTiles(points,meta.terrain,signal)
    ground=Float64Array.from(points,p=>interpolate(loaded.get(key(p))!,p,!!mode))
  }catch{
    signal.throwIfAborted()
    throw Error('전국 지형을 불러올 수 없습니다. 위치와 네트워크 연결을 확인하세요.')
  }
  if(!ground.some(h=>h>0))throw Error('육지 높이가 확인되지 않습니다. 육지 쪽으로 위치를 옮기세요.')
  try{
    const buildings=mode==='bare'?[]:await publicBuildings(points,signal,buildingHash)
    return {version,heights:ground,built,buildings}
  }catch{
    signal.throwIfAborted()
    return {version,heights:ground,built,buildings:[],buildError:true}
  }
}

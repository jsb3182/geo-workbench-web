import {xy,type XY} from '../../core/geo'
import {half} from '../flood/floodModel'
import {buildingIndex,buildingTile} from './nationalTiles'
import {scanBuildingTile,selectBuildings,type BuildingEntry} from './nationalBuildings'
import type {Building} from './streetData'

type Bounds=BuildingEntry['box']
type Index=Awaited<ReturnType<typeof buildingIndex>>
const ttl=5*60*1000,capacity=4,budget=96*1024**2

// 자동 지도에서는 침수 격자 6,561개를 만들지 않고 같은 범위의 네 모서리만 투영한다.
function windowBounds([lon,lat]:XY):Bounds{
  if(!Number.isFinite(lon)||!Number.isFinite(lat)||lon<124||lon>132.5||lat<32||lat>40)throw Error('국내 지도에서 시점을 고르세요.')
  const [e,n]=xy([lon,lat],4326,5186)
  const x:number[]=[],y:number[]=[]
  for(const dx of [-half,half])for(const dy of [-half,half]){
    const [a,b]=xy([e+dx,n+dy])
    x.push(a*1e6);y.push(b*1e6)
  }
  return {west:Math.min(...x),east:Math.max(...x),south:Math.min(...y),north:Math.max(...y)}
}

// 0.005도 격자에 교차하는 외곽의 순번만 담는다. 칸 경계를 지나는 건물은 한 번만 반환한다.
function cells(box:Bounds,visit:(key:number)=>void){
  for(let x=Math.floor(box.west/5000);x<=Math.floor(box.east/5000);x++)
    for(let y=Math.floor(box.south/5000);y<=Math.floor(box.north/5000);y++)visit(x*10000+y)
}

async function indexedTile(index:Index,key:string,signal:AbortSignal){
  const {rows,bytes}=await buildingTile(index.tiles,key,signal)
  signal.throwIfAborted()
  const items:BuildingEntry[]=[],grid=new Map<number,number[]>()
  let refs=0,vertices=0
  scanBuildingTile(key,rows,index.version,entry=>{
    const i=items.push(entry)-1
    vertices+=entry.count
    cells(entry.box,cell=>{
      if(++refs>1500000)throw Error('건물 공간 색인 한도를 초과했습니다.')
      const bucket=grid.get(cell)
      if(bucket)bucket.push(i)
      else grid.set(cell,[i])
    })
  })
  // 원본 용량에 배열·정점·참조 비용을 가산한다. 큰 타일은 현재 조회에만 사용한다.
  const cost=bytes+items.length*256+vertices*16+refs*12
  function query(box:Bounds,visit:(entry:BuildingEntry)=>void){
    const found=new Set<number>()
    cells(box,cell=>{
      for(const i of grid.get(cell)??[]){
        const b=items[i].box
        if(b.east<box.west||b.west>box.east||b.north<box.south||b.south>box.north)continue
        found.add(i)
      }
    })
    for(const i of Array.from(found).sort((a,b)=>a-b))visit(items[i])
  }
  return {cost,query}
}

type Tile=Awaited<ReturnType<typeof indexedTile>>
type Pending={controller:AbortController,users:number,result:Promise<unknown>}

export function globeFootprints(){
  const tiles=new Map<string,Tile>(),pending=new Map<string,Pending>()
  let lifetime=new AbortController(),expires=0,used=0,index:Index|undefined
  function clear(){
    lifetime.abort()
    for(const task of pending.values())task.controller.abort()
    pending.clear();tiles.clear()
    lifetime=new AbortController()
    index=undefined;used=expires=0
  }

  // 카메라가 움직이는 도중 같은 칸을 읽으면 요청을 공유한다. 한 요청의 취소가 다른 소비자를 끊지 않는다.
  function share<T>(key:string,signal:AbortSignal,read:(s:AbortSignal)=>Promise<T>):Promise<T>{
    signal.throwIfAborted()
    let entry=pending.get(key)
    if(!entry){
      if(pending.size>=capacity)throw Error('동시 건물 요청이 많습니다.')
      const controller=new AbortController()
      const result=Promise.resolve().then(()=>{
        if(!pending.get(key)?.users)controller.abort()
        return read(controller.signal)
      }).finally(()=>{
        if(pending.get(key)?.controller===controller)pending.delete(key)
      })
      entry={controller,result,users:0}
      pending.set(key,entry)
    }
    const task=entry
    task.users++
    return new Promise<T>((resolve,reject)=>{
      function abort(){
        reject(signal.reason)
        // 이전 이동 취소와 다음 이동이 연달아 오면 같은 전송을 이어 쓴다. clear는 즉시 취소한다.
        if(--task.users===0)setTimeout(()=>{
          if(task.users===0&&pending.get(key)===task){
            pending.delete(key)
            task.controller.abort()
          }
        },40)
      }
      signal.addEventListener('abort',abort,{once:true})
      task.result.then(value=>resolve(value as T),reject).finally(()=>signal.removeEventListener('abort',abort))
    })
  }

  async function tile(data:Index,key:string,signal:AbortSignal){
    const hit=tiles.get(key)
    if(hit){
      tiles.delete(key);tiles.set(key,hit)
      return hit
    }
    return share(key,signal,async s=>{
      const item=await indexedTile(data,key,s)
      s.throwIfAborted()
      if(item.cost<=budget){
        while(tiles.size>=capacity||used+item.cost>budget){
          const [oldest,prior]=tiles.entries().next().value!
          tiles.delete(oldest);used-=prior.cost
        }
        tiles.set(key,item);used+=item.cost
      }
      return item
    })
  }

  async function load(center:XY,signal:AbortSignal):Promise<Building[]>{
    signal.throwIfAborted()
    const point:XY=[...center],bounds=windowBounds(point)
    if(index&&Date.now()>=expires)clear()
    const active=AbortSignal.any([signal,lifetime.signal])
    const data=index??await share('index',active,async s=>{
      const next=await buildingIndex(s)
      s.throwIfAborted()
      expires=Date.now()+ttl
      index=next
      return next
    })
    active.throwIfAborted()
    const result=await selectBuildings(point,bounds,data.tiles,async(key,visit)=>{
      const item=await tile(data,key,active)
      active.throwIfAborted()
      item.query(bounds,visit)
    })
    active.throwIfAborted()
    return result
  }
  return {load,clear}
}

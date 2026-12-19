import {expect,test} from '@playwright/test'
import {createHash} from 'node:crypto'
import {gzipSync} from 'node:zlib'
import type {XY} from '../src/core/geo'
import {terrainPoints} from '../src/features/flood/floodModel'
import {globeFootprints} from '../src/features/street/globeFootprints'
import {publicBuildings} from '../src/features/street/nationalTiles'

const fetchOriginal=globalThis.fetch,now=Date.now
test.afterEach(()=>{globalThis.fetch=fetchOriginal;Date.now=now})
const signal=()=>new AbortController().signal
const sha=(b:Buffer)=>createHash('sha256').update(b).digest('hex')
const json=(data:unknown)=>Buffer.from(JSON.stringify(data))
const center:XY=[127.035,37.545],key='1270-375',file='buildings/'+key+'.bin'
const rect=(x:number,y:number,w=120)=>[x,y,x+w,y,x+w,y+w,x,y+w,x,y]
const site=rect(127035000,37545000),far=rect(127089000,37589000)
const first=[1,0,0,[site],1,9.5],second=[2,12,4,[far],0,0]
function fixture(content:Record<string,unknown>={[key]:[first,second]},version=2){
  const calls:string[]=[],files:Record<string,Buffer>={},tiles:Record<string,string>={}
  for(const [id,rows] of Object.entries(content)){
    const data=gzipSync(json(rows))
    tiles[id]=sha(data);files['buildings/'+id+'.bin']=data
  }
  const index=files['buildings/index.json']=json({version,tiles,release:'2026-12-16.0',skipped:1,count:20000,
    heights:{record:10000,floors:1,satellite:9999,assumed:0},footprints:{osm:15000,eastAsia:5000,overture:0}})
  files['index.json']=json({version:1,built:'2026-12-19',buildings:sha(index)})
  globalThis.fetch=async(url,init)=>{
    expect(String(url)).toMatch(/^\.\/korea\/(?:index\.json|buildings\/(?:index\.json|\d{4}-\d{3}\.bin))$/)
    expect(init).toMatchObject({credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',mode:'same-origin'})
    const k=String(url).slice(8);calls.push(k)
    return files[k]?new Response(new Uint8Array(files[k])):new Response(null,{status:404})
  }
  return {calls,files}
}

test('줌·미세 이동은 같은 공개 원본을 재사용하고 처음 읽은 좌표를 재투영한다',async()=>{
  const {calls}=fixture(),view=globeFootprints()
  const start=await view.load(center,signal())
  expect(start).toHaveLength(1)
  expect(start[0]).toMatchObject({height:9.5,heightSource:'satellite',footprint:'eastAsia'})
  start[0].rings[0][0][0]=900
  const moved=await view.load([127.0351,37.545],signal())
  expect(moved[0].rings[0][0][0]).toBeLessThan(-8)
  expect(await view.load([127.066,37.567],signal())).toEqual([])
  expect((await view.load([127.089,37.589],signal()))[0].height).toBe(12)
  expect(calls).toEqual(['index.json','buildings/index.json',file])
  expect(moved).toEqual(await publicBuildings(terrainPoints([127.0351,37.545]),signal()))
  expect(calls).toHaveLength(6)
})

test('네 타일에 걸친 v1 외곽과 안뜰은 한 번만 선택하고 타일 누락은 빈 장면으로 처리한다',async()=>{
  const outer=rect(126999100,37999100,1800),inner=rect(126999990,37999990,20)
  const keys=['1269-379','1269-380','1270-379','1270-380']
  const {calls}=fixture(Object.fromEntries(keys.map(k=>[k,[[3,0,5,[outer,inner]]]])),1)
  const view=globeFootprints()
  const rows=await view.load([127,38],signal())
  expect(rows).toHaveLength(1)
  expect(rows[0].rings).toHaveLength(2)
  expect(rows[0]).toMatchObject({footprint:'osm',height:16,heightSource:'floors'})
  expect(await view.load([127.0005,38.0005],signal())).toHaveLength(1)
  expect(await view.load([128,37],signal())).toEqual([])
  expect(calls).toHaveLength(6)
})

test('취소한 요청은 재사용을 방해하지 않고 동시 이동을 한 타일 요청으로 묶는다',async()=>{
  const {calls}=fixture(),view=globeFootprints(),controller=new AbortController()
  const request=globalThis.fetch
  globalThis.fetch=async(url,init)=>{
    if(String(url).endsWith('.bin'))controller.abort()
    return request(url,init)
  }
  const [a,b]=await Promise.allSettled([view.load(center,controller.signal),view.load(center,signal())])
  expect(a.status).toBe('rejected')
  expect(b.status).toBe('fulfilled')
  expect(calls).toEqual(['index.json','buildings/index.json',file])
  expect(await view.load(center,signal())).toHaveLength(1)
  await expect(view.load(center,AbortSignal.abort())).rejects.toThrow()
  expect(calls).toHaveLength(3)
})

test('세션 종료 시 수신을 중단하고 다시 열거나 5분이 지나면 새 배포의 색인과 타일을 읽는다',async()=>{
  const {calls}=fixture(),view=globeFootprints()
  const request=globalThis.fetch
  let cancelled=false
  globalThis.fetch=async(url,init)=>{
    if(String(url).endsWith('.bin')){
      view.clear()
      cancelled=!!init?.signal?.aborted
    }
    return request(url,init)
  }
  await expect(view.load(center,signal())).rejects.toThrow()
  expect(cancelled).toBe(true)
  globalThis.fetch=request
  expect(await view.load(center,signal())).toHaveLength(1)
  expect(calls.filter(k=>k==='index.json')).toHaveLength(2)
  const newer=fixture({[key]:[[4,18,5,[site],0,0]]})
  Date.now=()=>now()+301000
  expect((await view.load(center,signal()))[0].height).toBe(18)
  expect(newer.calls).toEqual(['index.json','buildings/index.json',file])
})

test('최근 네 칸만 유지하고 오래 사용하지 않은 칸은 다시 요청한다',async()=>{
  const content=Object.fromEntries(Array.from({length:5},(_,i)=>[(1270+i)+'-375',[]]))
  const {calls}=fixture(content),view=globeFootprints()
  for(const offset of [0,1,2,3,0,4,1])await view.load([center[0]+offset*.1,center[1]],signal())
  expect(calls.filter(k=>k.endsWith('.bin'))).toHaveLength(6)
  expect(calls.at(-1)).toBe('buildings/1271-375.bin')
})

test('좌표·버전·해시 오류와 화면 밖 도형 오류를 거부하고 손상된 타일이 캐시에 남지 않는다',async()=>{
  const {calls,files}=fixture(),view=globeFootprints()
  for(const point of [[0,0],[NaN,37],[127,41],[128,Infinity]] as XY[])await expect(view.load(point,signal())).rejects.toThrow()
  expect(calls).toHaveLength(0)
  const saved=files[file]
  files[file]=gzipSync(json([]))
  await expect(view.load(center,signal())).rejects.toThrow()
  files[file]=saved
  expect(await view.load(center,signal())).toHaveLength(1)
  fixture({[key]:[first,[2,0,0,[far],1,-1]]})
  await expect(globeFootprints().load(center,signal())).rejects.toThrow()
  fixture({[key]:[first]},3)
  await expect(globeFootprints().load(center,signal())).rejects.toThrow()
  fixture({[key]:Array.from({length:1000},(_,i)=>[i+1,0,0,[site],1,0])})
  await expect(globeFootprints().load(center,signal())).rejects.toThrow()
})

test('이동이 취소된 직후 새 요청이 같은 칸을 구독하면 이미 시작한 전송을 다시 열지 않는다',async()=>{
  const {calls}=fixture(),view=globeFootprints(),controller=new AbortController()
  const request=globalThis.fetch
  let reached!:()=>void,release!:()=>void
  const reachedTile=new Promise<void>(ok=>{reached=ok}),resume=new Promise<void>(ok=>{release=ok})
  globalThis.fetch=async(url,init)=>{
    if(String(url).endsWith('.bin')){
      reached()
      await resume
    }
    return request(url,init)
  }
  const before=view.load(center,controller.signal)
  await reachedTile
  controller.abort()
  const after=view.load([127.0351,37.545],signal())
  release()
  await expect(before).rejects.toThrow()
  expect(await after).toHaveLength(1)
  expect(calls.filter(k=>k===file)).toHaveLength(1)
})

test('초과 응답은 캐시하지 않고 작업자에서도 사이트 루트의 공개 건물 파일만 읽는다',async()=>{
  const {calls}=fixture(),view=globeFootprints()
  const request=globalThis.fetch
  const old=Object.getOwnPropertyDescriptor(globalThis,'location')
  try{
    Object.defineProperty(globalThis,'location',{value:{pathname:'/assets/map.worker.js'},configurable:true})
    let spoofed=true
    const check:string[]=[]
    globalThis.fetch=async(url,init)=>{
      const path=String(url)
      check.push(path)
      if(spoofed&&path.endsWith('.bin')){
        spoofed=false
        return new Response(new Uint8Array(1),{headers:{'content-length':String(24*1024*1024+1)}})
      }
      return request('.'+path,init)
    }
    await expect(view.load(center,signal())).rejects.toThrow()
    expect(await view.load(center,signal())).toHaveLength(1)
    expect(calls).toEqual(['index.json','buildings/index.json',file])
    expect(check.every(url=>url.startsWith('/korea/'))).toBe(true)
  }finally{
    if(old)Object.defineProperty(globalThis,'location',old)
    else Reflect.deleteProperty(globalThis,'location')
  }
})

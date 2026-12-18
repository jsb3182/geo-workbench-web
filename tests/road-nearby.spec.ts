import {expect,test} from '@playwright/test'
import {createHash} from 'node:crypto'
import {gzipSync} from 'node:zlib'
import type {XY} from '../src/core/geo'
import {nearbySegments} from '../src/features/roads/publicGraph'

const center:XY=[127,37]
const point=(x:number,y:number):XY=>[(12700000+x)/1e5,(3700000+y)/1e5]
// 가상 좌표는 경위도 1/100000도, 노드별 연결은 목적지 번호로 기록한다.
function graph(points:XY[],links:number[][]){
  const offsets=[0]
  for(const row of links)offsets.push(offsets.at(-1)!+row.length)
  const targets=links.flat()
  return new Uint32Array([points.length,targets.length,
    ...points.map(p=>12700000+p[0]),...points.map(p=>3700000+p[1]),
    ...offsets,...targets,...targets.map(()=>100)])
}

test('왕복·평행 링크와 같은 위치의 중복 노드를 한 선으로 그리고 일방통행도 빠뜨리지 않는다',()=>{
  const g=graph([[0,0],[100,0],[0,100],[100,0],[1000,1000],[2000,2000]],
    [[0,1,1,3],[0],[1],[1],[5],[]])
  const lines=nearbySegments(g,center)
  expect(lines).toHaveLength(2)
  expect(lines.map(line=>line.map(String).sort())).toEqual(expect.arrayContaining([
    [String(center),String(point(100,0))].sort(),[String(point(0,100)),String(point(100,0))].sort()
  ]))
  expect(nearbySegments(g,[128,36])).toEqual([])
})

test('화면을 가로지르는 긴 링크는 양끝이 밖에 있어도 남기고 동서·남북 700m에서 자른다',()=>{
  const g=graph([[-2000,0],[2000,0],[0,2000],[0,-2000],[900,0],[0,20000]],
    [[1],[0],[3],[],[5],[]])
  const lines=nearbySegments(g,center)
  expect(lines).toHaveLength(2)
  const dx=111195*Math.cos(center[1]*Math.PI/180)
  const metres=lines.flat().map(([x,y])=>[Math.round((x-127)*dx),Math.round((y-37)*111195)])
  expect(metres).toEqual(expect.arrayContaining([[-700,0],[700,0],[0,700],[0,-700]]))
})

test('잘못된 중심, 손상된 오프셋·노드·목적지·길이를 거부하고 조회 범위 밖도 검증한다',()=>{
  const g=graph([[1000,1000],[2000,2000]],[[1],[]])
  for(const bad of [[127,NaN],[130,Infinity],[37,127],[0,0]] as XY[])
    expect(()=>nearbySegments(g,bad)).toThrow()
  for(const [index,value] of [[2,18000001],[5,9000001],[6,1],[7,2],[8,0],[9,2],[10,0],[10,0xffffffff]]){
    const bad=g.slice()
    bad[index]=value
    expect(()=>nearbySegments(bad,center)).toThrow('도로망')
  }
  expect(()=>nearbySegments(g.slice(0,-1),center)).toThrow('도로망')
})

test('밀집 구간도 선분 수를 6000개 이내로 제한한다',()=>{
  const points=Array.from({length:6003},(_,i):XY=>[i%100,Math.floor(i/100)])
  const g=graph(points,points.map((_,i)=>i?[0]:[]))
  expect(nearbySegments(g,center)).toHaveLength(6000)
  g[g.length-1]=0
  expect(()=>nearbySegments(g,center)).toThrow('도로망')
})

test('워커가 같은 출처의 고정 경로만 요청하고 주변 도로와 길찾기에 도로망을 재사용한다',async()=>{
  const g=graph([[0,0],[100,0]],[[1],[0]])
  const compressed=gzipSync(Buffer.from(g.buffer))
  const sha256=createHash('sha256').update(compressed).digest('hex')
  const urls:string[]=[],messages:unknown[]=[]
  const scope={postMessage:(value:unknown)=>messages.push(value),onmessage:undefined as unknown as (e:{data:object})=>Promise<void>}
  const previous=Object.getOwnPropertyDescriptor(globalThis,'self')
  const fetch=globalThis.fetch
  Object.defineProperty(globalThis,'self',{value:scope,configurable:true})
  globalThis.fetch=async(input,options)=>{
    urls.push(String(input))
    expect(options).toMatchObject({mode:'same-origin',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'})
    if(input==='/roads/index.json')return Response.json({parts:1,size:compressed.length,sha256})
    return new Response(new Uint8Array(compressed))
  }
  try{
    await import('../src/features/roads/publicRoad.worker')
    await scope.onmessage({data:{id:1,center}})
    expect(messages.at(-1)).toEqual({id:1,result:[[center,point(100,0)]]})
    await scope.onmessage({data:{id:2,a:center,targets:[point(100,0)]}})
    expect(messages.at(-1)).toMatchObject({id:2,result:[{meters:10}]})
    expect(urls).toEqual(['/roads/index.json','/roads/0.bin?v='+sha256])
  }finally{
    globalThis.fetch=fetch
    if(previous)Object.defineProperty(globalThis,'self',previous)
    else Reflect.deleteProperty(globalThis,'self')
  }
})

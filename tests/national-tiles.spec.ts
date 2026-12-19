import {expect,test} from '@playwright/test'
import {createHash} from 'node:crypto'
import {gzipSync} from 'node:zlib'
import {nationalTiles,overview} from '../src/features/street/nationalTiles'
import {terrainPoints} from '../src/features/flood/floodModel'

const original=globalThis.fetch
test.afterEach(()=>{globalThis.fetch=original})
const sha=(bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex')
const json=(data:unknown)=>Buffer.from(JSON.stringify(data))
const grid=()=>terrainPoints([127,37.5])
const signal=()=>new AbortController().signal
const tile=(height:number,ramp=false)=>{
  const raw=Buffer.alloc(901*901*2)
  for(let y=0;y<=900;y++){
    raw.writeInt16LE(height+(ramp?y:0),2*y*901)
    if(ramp)for(let x=1;x<=900;x++)raw.writeInt16LE(2,2*(y*901+x))
  }
  return gzipSync(raw)
}

function mock({terrain=tile(90),small=gzipSync(Buffer.alloc(850*800*2)),buildingKey='1300-390'}={}){
  const calls:string[]=[]
  const keys=Object.fromEntries(Array.from({length:1088},(_,i)=>[(496+i%34)+'-'+(128+Math.floor(i/34)),sha(terrain)]))
  const buildings=gzipSync(json([[1,10,3,[[127000000,37500000,127000040,37500000,127000040,37500040,127000000,37500000]]]]))
  const files:Record<string,Uint8Array>={
    'terrain/index.json':json({version:1,tiles:keys}),
    'buildings/index.json':json({version:1,count:10000,skipped:0,tiles:{[buildingKey]:sha(buildings)}}),
    'overview.bin':small,
    ['buildings/'+buildingKey+'.bin']:buildings
  }
  files['index.json']=json({version:1,built:'2026-12-18',terrain:sha(files['terrain/index.json']),
    buildings:sha(files['buildings/index.json']),overview:sha(small)})
  globalThis.fetch=async(url,init)=>{
    expect(init).toMatchObject({mode:'same-origin',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'})
    expect(init?.signal).toBeTruthy()
    expect(String(url)).toMatch(/^\.\/korea\/(?:(?:buildings|terrain)\/)?(?:index\.json|(?:overview|\d+-\d+)\.bin)$/)
    const key=String(url).slice(8)
    calls.push(key)
    const bytes=files[key]??(key.startsWith('terrain/')?terrain:null)
    return bytes?new Response(new Uint8Array(bytes)):new Response(null,{status:404})
  }
  return {files,calls}
}

test('전국 축소판은 부호와 순서를 보존하고 원본은 선택 전까지 받지 않는다',async()=>{
  const raw=Buffer.alloc(850*800*2)
  raw.writeInt16LE(-301,0)
  raw.writeInt16LE(1800,2)
  const {calls}=mock({small:gzipSync(raw)})
  const values=await overview(signal())
  expect(values).toHaveLength(850*800)
  expect([...values.slice(0,2)]).toEqual([-301,1800])
  expect(calls).toEqual(['index.json','overview.bin'])
})

test('경계 네 장을 한 번씩 읽고 행별 차분과 남북 방향 및 양선형 보간을 복원한다',async()=>{
  const {calls}=mock({terrain:tile(30,true)})
  const points=grid()
  points[0]=[127+1.5/3600,37.5+.25/3600]
  const result=await nationalTiles(points,signal())
  expect(result.heights).toHaveLength(6561)
  expect(result.heights[0]).toBeCloseTo(30+1.5*2+899.75,6)
  expect(result.heights[3280]).toBeCloseTo(930,5)
  expect(result.built).toBe('2026-12-18')
  expect(result.buildings).toEqual([])
  expect(result.buildError).toBeFalsy()
  expect(calls.filter(k=>k.endsWith('.bin')).sort()).toEqual(['terrain/507-149.bin','terrain/507-150.bin','terrain/508-149.bin','terrain/508-150.bin'])
})

test('연안은 음수 높이를 잘라내되 바다만 있거나 무자료인 영역은 거부한다',async()=>{
  mock({terrain:tile(-10,true)})
  expect((await nationalTiles(grid(),signal())).heights).toContain(0)
  for(const value of [-20,-32768]){
    mock({terrain:tile(value)})
    await expect(nationalTiles(grid(),signal())).rejects.toThrow()
  }
})

test('건물 없음과 손상 및 누락을 구분하고 지형은 유지한다',async()=>{
  const {files}=mock({buildingKey:'1270-375'})
  expect((await nationalTiles(grid(),signal())).buildings).toHaveLength(1)
  files['buildings/1270-375.bin']=gzipSync(json([]))
  expect((await nationalTiles(grid(),signal())).buildError).toBe(true)
  delete files['buildings/index.json']
  const partial=await nationalTiles(grid(),signal())
  expect(partial.buildError).toBe(true)
  expect(partial.heights[3280]).toBe(90)
  const bad=mock({buildingKey:'../../x'})
  expect((await nationalTiles(grid(),signal())).buildError).toBe(true)
  expect(bad.calls.some(k=>k.includes('..'))).toBe(false)
})

test('해시가 다른 색인·타일과 압축 해제 한도 초과 또는 잘린 파일은 거부한다',async()=>{
  for(const key of ['terrain/index.json','terrain/508-150.bin','overview.bin']){
    const {files}=mock()
    files[key]=key==='terrain/index.json'?Buffer.concat([files[key],Buffer.from(' ')]):tile(100)
    await expect(key==='overview.bin'?overview(signal()):nationalTiles(grid(),signal())).rejects.toThrow()
  }
  for(const small of [gzipSync(Buffer.alloc(850*800*2+1)),gzipSync(Buffer.alloc(10)),Buffer.from('invalid')]){
    mock({small})
    await expect(overview(signal())).rejects.toThrow()
  }
  mock({terrain:gzipSync(Buffer.alloc(901*901*2+1))})
  await expect(nationalTiles(grid(),signal())).rejects.toThrow()
})

test('잘못된 좌표와 취소된 요청은 조회하지 않고 건물 수신 중 취소도 존중한다',async()=>{
  const {calls}=mock()
  const points=grid()
  points[0]=[128,37.5]
  await expect(nationalTiles(points,signal())).rejects.toThrow()
  await expect(overview(AbortSignal.abort())).rejects.toThrow()
  expect(calls).toEqual([])
  const controller=new AbortController(),request=globalThis.fetch
  globalThis.fetch=async(url,init)=>{
    if(String(url).includes('buildings'))controller.abort()
    return request(url,init)
  }
  await expect(nationalTiles(grid(),controller.signal)).rejects.toThrow(/abort/i)
})

test('길이 헤더가 없어도 초과 스트림은 즉시 닫는다',async()=>{
  let stopped=false
  globalThis.fetch=async()=>new Response(new ReadableStream({
    start(c){c.enqueue(new Uint8Array(1025))},
    cancel(){stopped=true}
  }))
  await expect(overview(signal())).rejects.toThrow()
  expect(stopped).toBe(true)
})

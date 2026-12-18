import {expect,test} from '@playwright/test'
import {nearbyPlaces,nearbyTerms,placePage} from '../src/api/vworld'

type Bounds=[number,number,number,number]
const bounds:Bounds=[126.97,37.55,126.98,37.56]
const item={title:'가상 카페',point:{x:'126.975',y:'37.555'}}
function response(items:unknown[],total=items.length,size=1000){
  return {status:'OK',page:{current:'1',size:String(size),total:String(Math.ceil(total/size))},
    record:{total:String(total)},result:{items}}
}

// 실제 요청 없이 격리 프레임에 전달한 검색 조건과 응답 처리까지 확인한다.
const urls:URL[]=[]
let reply:unknown
const original=['window','document'].map(name=>({name,descriptor:Object.getOwnPropertyDescriptor(globalThis,name)}))
test.beforeEach(()=>{
  urls.length=0
  reply={status:'NOT_FOUND'}
  const frame={contentWindow:{},sandbox:new Set<string>(),srcdoc:'',remove(){}}
  const host=Object.assign(new EventTarget(),{location:new URL('https://example.test')})
  const append=()=>{
    const src=frame.srcdoc.match(/<script src="([^"]+)"/)![1]
    urls.push(new URL(src.replaceAll('&amp;','&')))
    host.dispatchEvent(Object.assign(new Event('message'),{source:frame.contentWindow,origin:'null',data:{response:reply}}))
  }
  Object.defineProperty(globalThis,'window',{value:host,configurable:true})
  Object.defineProperty(globalThis,'document',{value:{createElement:()=>frame,body:{append}},configurable:true})
})
test.afterEach(()=>{
  for(const {name,descriptor} of original){
    if(descriptor)Object.defineProperty(globalThis,name,descriptor)
    else Reflect.deleteProperty(globalThis,name)
  }
})

test('주변 시설은 국내 소범위와 분류명만 한 번 보내며 일반 장소 검색은 열 건을 유지한다',async()=>{
  reply=response(Array.from({length:121},(_,i)=>({...item,title:'카페 '+i})))
  const found=await nearbyPlaces('test','카페',bounds)
  expect(found.rows).toHaveLength(121)
  expect(found.total).toBe(121)
  expect(urls).toHaveLength(1)
  expect(urls[0].origin+urls[0].pathname).toBe('https://api.vworld.kr/req/search')
  expect(Object.fromEntries(urls[0].searchParams)).toMatchObject({type:'place',request:'search',query:'카페',
    bbox:'126.97,37.55,126.98,37.56',size:'1000',page:'1',crs:'EPSG:4326'})
  reply=response([item],1,10)
  expect((await placePage('test','가상 카페',1)).rows).toHaveLength(1)
  expect(urls[1].searchParams.get('size')).toBe('10')
  expect(urls[1].searchParams.has('bbox')).toBe(false)
})

test('천 건을 넘어도 다음 페이지를 요청하지 않고 중복 제거 전 전체 건수를 보존한다',async()=>{
  const rows=Array.from({length:1000},(_,i)=>({...item,title:'카페 '+i}))
  rows[999]=rows[0]
  reply=response(rows,1100)
  const found=await nearbyPlaces('test','카페',bounds)
  expect(found.rows).toHaveLength(999)
  expect(found.total).toBe(1100)
  expect(urls).toHaveLength(1)
})

test('허용한 분류명만 조회하며 결과 없음과 브이월드 오류를 구별한다',async()=>{
  expect(new Set(nearbyTerms).size).toBe(20)
  for(const term of nearbyTerms)expect(await nearbyPlaces('test',term,bounds)).toEqual({rows:[],total:0})
  reply=response([])
  expect(await nearbyPlaces('test','카페',bounds)).toEqual({rows:[],total:0})
  reply={status:'ERROR'}
  await expect(nearbyPlaces('test','카페',bounds)).rejects.toThrow('거절')
})

test('원문·국외·과대·역전·잘못된 경계와 취소 요청은 전송하지 않는다',async()=>{
  for(const term of ['','카페 ','내 위치 카페','카페&query=다른값','카페\n'])
    await expect(nearbyPlaces('test',term,bounds)).rejects.toThrow('시설')
  for(const box of [[123,37,123.01,37.01],[127,40,127.01,40.01],[127,37,127.2,37.01],[127,37,127.01,37.2],
    [127,37,126.99,37.01],[127,37,127.01,37],[127,37,NaN,37.01],[127,37,127.01,Infinity],
    [127,37,127.01,37.01,'질문 원문'],['127',37,127.01,37.01]])
    await expect(nearbyPlaces('test','카페',box as Bounds)).rejects.toThrow('범위')
  await expect(nearbyPlaces('test','카페',bounds,AbortSignal.abort())).rejects.toMatchObject({name:'AbortError'})
  expect(urls).toHaveLength(0)
})

test('페이지·원본 행 수 불일치와 열한 번째 이후 손상된 지점을 결과에 섞지 않는다',async()=>{
  const rows=Array(10).fill(item)
  for(reply of [response([item],1,10),response(rows,11),response(Array(1001).fill(item)),response([],1),
    {...response([item]),page:{size:1000,current:2,total:1}},{...response([item]),record:null},
    {status:'OK',result:{items:[item]}},response([...rows,{...item,point:{x:'0x7f',y:37}}]),
    response([...rows,{...item,title:'<script>'}]),response([...rows,{...item,point:{x:137,y:37}}])])
    await expect(nearbyPlaces('test','카페',bounds)).rejects.toThrow('장소 검색 응답')
})

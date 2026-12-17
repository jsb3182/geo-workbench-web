import {expect,test} from '@playwright/test'
import {addressLookup,placeLookup,placePage,placeResults,publicQueries,readPlacePage,type PlacePage,type PlaceResult} from '../src/api/vworld'

const item={title:'수림역',point:{x:'127',y:'38'}}
const rows=(...items:unknown[])=>({result:{items}})
test('정확한 이름부터 표시하고 같은 이름과 지점만 합치며 응답 원본을 유지한다',()=>{
  const source=rows({...item,title:'수림역 광장'}, {...item,title:'수 림역',point:{x:128,y:37}},
    {...item,title:' 수림역 ',address:{road:' 수림로 1 ',parcel:' 예시동 1 ',other:'제외'}},
    {...item,point:{x:127,y:38}})
  const result:PlaceResult[]=placeResults(source,'수 림역')
  expect(result.map(r=>[r.address,r.lon])).toEqual([['수 림역',128],['수림역',127],['수림역 광장',127]])
  expect(result[1]).toEqual({address:'수림역',lon:127,lat:38,x:expect.closeTo(200000),y:expect.closeTo(600000),
    road:'수림로 1',parcel:'예시동 1',source:'국토교통부 브이월드'})
  expect(source.result.items[0]).toMatchObject({title:'수림역 광장'})
  expect(placeResults(rows({...item,title:'합성공원'},{...item,title:'ABC역'}),'abc역')[0].address).toBe('ABC역')
})
test('후보 목록은 열 곳으로 제한하고 비어 있는 주소를 강제로 변환하지 않는다',()=>{
  const items=Array.from({length:12},(_,i)=>({...item,title:'가상역 '+i,address:{road:null,parcel:''}}))
  const result=placeResults(rows(...items),'가상역')
  expect(result).toHaveLength(10)
  expect(result[0].road).toBeUndefined()
  expect(result[0].parcel).toBeUndefined()
})
test('검색 결과 없음과 누락·오염된 응답을 구분하고 잘못된 후보를 임의 선택하지 않는다',()=>{
  for(const data of [null,rows()])expect(()=>placeResults(data,'가상역')).toThrow('장소를 찾지 못했습니다')
  for(const data of [undefined,{}, {result:{}},{result:{items:'장소'}},rows(null),rows({}),
    ...[' ',123,'<b>역</b>','숨김\u202e역','역\n이름','가'.repeat(501)].map(title=>rows(item,{...item,title})),
    ...[{}, {x:133,y:38},{x:127,y:30},{x:NaN,y:38},{x:[127],y:38},{x:'0x7f',y:'38'}].map(point=>rows(item,{...item,point})),
    ...['주소',{road:42},{parcel:'<script>'}].map(address=>rows({...item,address}))]){
    expect(()=>placeResults(data,'가상역')).toThrow('장소 검색 응답')
  }
})
test('비어 있는 배열 칸을 결과 없음이나 단일 후보로 처리하지 않는다',()=>{
  const items=new Array(2)
  items[0]=item
  expect(()=>placeResults({result:{items}},'가상역')).toThrow('장소 검색 응답')
})
test('이미 취소한 장소·주소·역주소 요청은 브라우저 접근이나 호출 수 증가 없이 끝난다',async()=>{
  const signal=AbortSignal.abort('사용자 취소')
  const before=publicQueries.value
  for(const request of [placeLookup('key','가상역',signal),addressLookup('key','ROAD','가상로 1',undefined,signal),
    addressLookup('key','BOTH','',[127,38],signal)]){
    await expect(request).rejects.toMatchObject({name:'AbortError'})
  }
  expect(publicQueries.value).toBe(before)
})

const candidates=Array.from({length:10},(_,i)=>({...item,title:'수림역 '+i}))
const first={...rows(...candidates),page:{current:'1',size:'10',total:'60'},record:{total:'594'}}
test('장소 페이지는 숫자 문자열과 정수로 온 페이지, 전체 건수, 마지막 결과 수를 대조한다',()=>{
  const start:PlacePage=readPlacePage(first,'수림역 9',1)
  expect(start).toMatchObject({page:1,pages:60,total:594})
  expect(start.rows[0].address).toBe('수림역 9')
  const end=readPlacePage({...rows(...candidates.slice(0,4)),page:{current:60,size:10,total:60},record:{total:594}},'수림역',60)
  expect(end).toMatchObject({page:60,pages:60,total:594})
  expect(end.rows).toHaveLength(4)
})
test('중복 제거 전 원본 개수로 검증하고 단건과 페이지 정보 없는 기존 응답을 구분한다',()=>{
  const last={page:{current:2,size:10,total:2},record:{total:12},...rows(item,item)}
  const page=readPlacePage(last,'수림역',2)
  expect(page.total).toBe(12)
  expect(page.rows).toHaveLength(1)
  const single={page:{current:1,size:10,total:1},record:{total:1},...rows(item)}
  expect(readPlacePage(single,'수림역',1)).toEqual({rows:page.rows,page:1,pages:1,total:1})
  expect(readPlacePage(rows(item),'수림역',1)).toEqual({rows:page.rows,page:1,pages:1})
  expect(()=>readPlacePage(rows(item),'수림역',2)).toThrow('장소 검색 응답')
  expect(()=>readPlacePage(null,'수림역',1)).toThrow('장소를 찾지 못했습니다')
})
test('누락·불일치·과다·비정상 수치가 있는 페이지를 기존 결과에 섞지 않는다',()=>{
  const p=first.page
  for(const bad of [{...rows(item),page:p},{...rows(item),record:first.record},
    {...first,page:null},{...first,record:{}},{...first,...rows(item)},rows(...candidates,item),
    {...first,...rows(...candidates,item)},{...first,page:{...p,current:2}},{...first,page:{...p,size:9}},
    {...first,page:{...p,total:59}},{...first,record:{total:601}},{...first,...rows(...candidates.slice(1),null)},
    ...[true,[1],'1e0','1.0','0x01','',0,-1,1.5,Infinity,Number.MAX_SAFE_INTEGER+1].map(current=>({...first,page:{...p,current}}))]){
    expect(()=>readPlacePage(bad,'수림역',1)).toThrow('장소 검색 응답')
  }
  expect(()=>readPlacePage(first,'수림역',2)).toThrow('장소 검색 응답')
  expect(()=>readPlacePage({...first,page:{...p,current:60}},'수림역',60)).toThrow('장소 검색 응답')
})
test('취소되거나 유효하지 않은 페이지 요청은 브라우저 접근과 공용 호출 집계 전에 거부한다',async()=>{
  const before=publicQueries.value
  for(const page of [0,-1,1.5,NaN,Infinity,Number.MAX_SAFE_INTEGER]){
    await expect(placePage('key','수림역',page)).rejects.toThrow('페이지')
  }
  await expect(placePage('key','수림역',2,AbortSignal.abort())).rejects.toMatchObject({name:'AbortError'})
  expect(publicQueries.value).toBe(before)
})

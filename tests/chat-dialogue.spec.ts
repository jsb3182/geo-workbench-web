import {expect,test} from '@playwright/test'
import {checkMcp,followUp} from '../src/features/chat/dialogue'

const query='서울역에서 용산역까지 최단거리 알려줘'
const route={intent:'shortest_path',adapter:'v0.4.1',arguments:{origin_span:[0,3],destination_span:[6,9]},requires_confirmation:true,calculated:false}
const parcel={intent:'parcels',adapter:'v0.5.0',arguments:{scope:'center',metric:'sum',radius:500,relation:'intersect'},requires_confirmation:true,calculated:false}
const parcels='지도 중심 반경 500m에 걸치는 필지 면적 합계 알려줘'

test('현행 MCP 두 도구의 조건을 질문에서 독립적으로 복원한다',()=>{
  expect(checkMcp(query,JSON.stringify(route,null,2))).toEqual({tool:'route',a:'서울역',b:'용산역'})
  expect(checkMcp('부산역에서 해운대역까지 최단거리',JSON.stringify({...route,arguments:{origin_span:[0,3],destination_span:[6,10]}}))).toMatchObject({b:'해운대역'})
  expect(checkMcp(parcels,JSON.stringify(parcel))).toEqual(parcel.arguments)
  expect(checkMcp('현재 화면 안에 있는 필지 개수 알려줘',JSON.stringify({...parcel,arguments:{metric:'count',scope:'screen'}}))).toEqual({scope:'screen',metric:'count'})
  expect(checkMcp('서울역 반경 500m에 걸치는 필지 면적 합계',JSON.stringify({...parcel,arguments:{...parcel.arguments,scope:'place',place_span:[0,3]}}))).toMatchObject({place:'서울역'})
})

test('확인 생략, 조작된 위치, 중복 필드, 잘못된 모델과 추가 명령은 거부한다',()=>{
  for(const bad of [{calculated:true},{requires_confirmation:1},{adapter:'v0.5.0'},{intent:'line'},{command:'run'},
    {arguments:{...route.arguments,origin_span:[0,2]}},{arguments:{...route.arguments,origin_span:[0,3,5]}},
    {arguments:{...route.arguments,destination_span:[0,3]}},{arguments:{...route.arguments,place:'부산역'}}]){
    expect(()=>checkMcp(query,JSON.stringify({...route,...bad}))).toThrow()
  }
  for(const raw of ['','{}','[]','null','[1]','x'.repeat(2100), JSON.stringify(route).replace('{','{"calculated":true,')])
    expect(()=>checkMcp(query,raw)).toThrow()
  for(const q of [query.replace('최단거리','직선거리'),query+' 01012345678',query+' 삭제','@'+query,query+'\n추가'])
    expect(()=>checkMcp(q,JSON.stringify(route))).toThrow()
  for(const bad of [{radius:501},{relation:'within'},{scope:'previous'},{place_span:[0,3]},{min:20},{max:20},{metric:'mean'}])
    expect(()=>checkMcp(parcels,JSON.stringify({...parcel,arguments:{...parcel.arguments,...bad}}))).toThrow()
})

test('앞선 분석의 조건을 바꾸는 짧은 질문만 이어서 받는다',()=>{
  expect(followUp('그럼 직선으로는?')).toEqual({pair:'line'})
  expect(followUp('반대로 차로 가면요?')).toEqual({pair:'route',reverse:true})
  expect(followUp('그럼 평균은요?')).toEqual({metric:'mean'})
  expect(followUp('그럼 총 넓이는?')).toEqual({metric:'sum'})
  expect(followUp('1.5km로 바꿔 줘')).toEqual({radius:1500})
  expect(followUp('오백 미터로 해 줘')).toEqual({radius:500})
  for(const s of ['도보로는?','해운대역 직선거리는?','그럼 3km 말고 1km','500m + 100m','-1km','그럼 평균 속도는?','전체 삭제해','강남역 면적은?'])
    expect(followUp(s)).toBeUndefined()
})

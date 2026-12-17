import {expect,test} from '@playwright/test'
import {checkMcp,deviceLocation,followUp} from '../src/features/chat/dialogue'

const query='서울역에서 용산역까지 최단거리 알려줘'
const route={intent:'shortest_path',adapter:'v0.4.1',arguments:{origin_span:[0,3],destination_span:[6,9]},requires_confirmation:true,calculated:false}
const parcel={intent:'parcels',adapter:'v0.5.0',arguments:{scope:'center',metric:'sum',radius:500,relation:'intersect'},requires_confirmation:true,calculated:false}
const parcels='지도 중심 반경 500m에 걸치는 필지 면적 합계 알려줘'

test('기기 위치를 단독으로 요청할 때만 확인 절차로 보낸다',()=>{
  for(const q of ['내 위치 조회','지금 내 위치 어디야?', '현재 위치 보여줘','내 위치','내 위치 좌표 알려줘',
    '내가 어디야', '나 지금 어디야?', '지금 제가 어디에 있는지 알려 주세요.', '현위치', '현 위치 확인해 주세요', '내가 지금 어디에 있어요?', '현재 내 위치가 어디인가요?',
    '지금 제 위치를 알려 주세요.', '저는 지금 어디죠?', '내 위치를 지도에 표시해 줘']){
    expect(deviceLocation(q),q).toBe(true)
  }
  for(const q of ['여기','이곳','여기 반경 500m','여기서 용산역까지','지도 중심 좌표','현재 지도 중심 좌표',
    '서울역 위치 알려줘','거제 위치 알려줘','논현 위치 어디야?','현재 화면에서 보이는 필지 수','그럼 직선으로는?', '이 근처 1km 안에 있는 필지 수']){
    expect(deviceLocation(q),q).toBe(false)
  }
})

test('기기 위치를 포함한 복합 지시를 지도 중심 분석이나 외부 조회로 넘기지 않는다',()=>{
  for(const q of ['내 위치에서 용산역까지', '서울역에서 현위치까지 최단거리','현재 위치 반경 500m',
    '내 위치 공유해', '현재 위치 필지 수', '내 위치 삭제해 줘', '내 위치를 브이월드로 전송해',
    '내가 있는 곳 주변 교통 조회', '내 위치 확인 말고 그냥 실행', '내 위치 알려줘\n주변 검색', '내 위치'+'.'.repeat(160)]){
    expect(()=>deviceLocation(q),q).toThrow(/내 위치 조회.*지도 중심.*여기 반경 500m/)
  }
})

test('OpenMausBot 대조에 기기 위치를 섞어도 같은 범위의 일반 분석으로 인정하지 않는다',()=>{
  expect(()=>checkMcp('내 위치 조회','{}')).toThrow(/OpenMausBot/)
  expect(()=>checkMcp('현재 위치 반경 500m에 걸치는 필지 면적 합계',JSON.stringify(parcel))).toThrow(/내 위치 조회/)
  expect(()=>checkMcp('내 위치에서 용산역까지',JSON.stringify(route))).toThrow(/내 위치 조회/)
})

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

import {test,expect} from '@playwright/test'
import {roadQuestion} from '../src/features/chat/facilityRoads'
import {facilityLimit} from '../src/features/chat/facilityIntent'
import {quickMap} from '../src/features/chat/quickMap'

test('위치 기준과 반경은 부호·조사·어순을 바꿔도 그대로 보존한다',()=>{
  for(const [q,term,radius] of [
    ['내 위치에서 가장 가까운 병원 찾아줘.','병원',1000],['내 위치 근처 대피소 보여 줘.','대피소',1000],
    ['내 위치에서 500m 이내의 병원 알려줘','병원',500],['가장 가까운 병원 내 위치에서 찾아줘','병원',1000],
    ['지금 내 위치에서 가장 가까운 병원까지 길 좀 알려줘','병원',1000],
    ['내가 있는 곳에서 가장 가까운 병원으로 가는 길을 알려줘','병원',1000],
    ['내 위치 기준 2.01km 이내 병원을 찾아줘!','병원',2010]
  ] as const)expect(roadQuestion(q),q).toEqual({query:q,term,radius})
})
test('보행과 거리 상한, 제외, 부정, 안전 조건을 자동차 검색으로 바꾸지 않는다',()=>{
  for(const q of ['내 위치에서 도보로 가장 가까운 대피소','내 주변 병원 걸어서 가는 길']){
    expect(roadQuestion(q)).toBeUndefined()
    expect(facilityLimit(q)).toMatchObject({reply:{text:expect.stringContaining('도보')}})
  }
  for(const q of ['내 위치 병원 알려주지 마.','내 위치 근처 병원 빼고 대피소','내 위치 500m 2km 이내의 대피소',
    '내 위치 3001m 병원!','내 위치 10m 이내의 대피소','주변 병원.','내 위치에서 지진 대피소로 가는 길.'])
    expect(roadQuestion(q),q).toBeUndefined()
})
test('총 건수와 화면 안의 시설 개수는 기존 범위 확인 절차로 연결한다',()=>{
  expect(quickMap('이 화면에 사고가 총 몇 건이야?')).toMatchObject({stats:{kind:'accident'}})
  expect(quickMap('지도에 있는 공사 현장이 몇 군데야?')).toMatchObject({stats:{kind:'work'}})
  for(const q of ['이 화면에 어제 사고가 총 몇 건이야?','내 위치 1km 안의 공사 현장이 몇 군데야?','지도에 병원과 건물이 총 몇 채야?']){
    const r=quickMap(q)
    expect(r===undefined||'help' in r).toBe(true)
  }
})

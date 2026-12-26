import {expect,test} from '@playwright/test'
import {quickMap} from '../src/features/chat/quickMap'
import {freeQuestion} from '../src/features/chat/freeQuestion'
import {terrainPlan} from '../src/features/chat/terrainChat'

test('공손한 시설 건수 질문과 CCTV 대수를 별개로 제안한다',()=>{
  expect(freeQuestion('용산역 주위에 편의점은 총 몇 군데인지 알려 줄래요?',{}))
    .toMatchObject({assembled:true,plan:{tool:'place',a:'용산역',near:'편의점',radius:500}})
  expect(quickMap('현재 화면 위에 보이는 CCTV가 몇 대나 있나요?')).toMatchObject({stats:{kind:'camera'}})
  for(const q of ['어제 CCTV는 몇 대 있었어?','도로 사고 차량이 몇 대야?','서울 전체 CCTV가 몇 대야?']){
    expect(quickMap(q)).not.toEqual(expect.objectContaining({stats:expect.anything()}))
  }
})

test('등고선 지도·경사율 질문에서 장소·단위·이전 위치를 확인한다',()=>{
  expect(terrainPlan('서울 남산 10m 등고선 지도로 보고 싶어')).toMatchObject({plan:{title:'서울 남산',mode:'contour',interval:10}})
  expect(terrainPlan('강릉 경포대 경사율은 얼마야?')).toMatchObject({plan:{title:'강릉 경포대',mode:'slope'}})
  expect(terrainPlan('거기 표고는?',[127,38])).toMatchObject({plan:{mode:'elevation',point:[127,38]}})
  expect(terrainPlan('한라산 등고선 2.50m로 보여줘')).not.toHaveProperty('plan')
  expect(terrainPlan('경포대 경사율은 얼마야?',undefined,{title:'서울 남산',mode:'relief'})).toMatchObject({plan:{title:'강릉 경포대'}})
  expect(terrainPlan('여기 3D 지형',undefined,{title:'남산',point:[127,38],mode:'relief'})).toMatchObject({plan:{title:'현재 지도 중심',point:undefined}})
})

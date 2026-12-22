import {test,expect} from '@playwright/test'
import {quickMap} from '../src/features/chat/quickMap'

for(const [q,kind] of [
  ['지금 보고 있는 지도에 교통사고 몇 건이야?','accident'],['사고 분포 보여줘','accident'],
  ['공사 통계','work'],['현재 화면의 통제 구간이 몇 개인지 알려 줘','block'],
  ['여기서 CCTV 통계지도 보여줘','camera'],['주의운전 구간 분포도 보고 싶어','safe'],
  ['이 지도에 건물이 몇 채 있어?','building'],['현재 화면 작업 결과 밀집도','result']
])test('화면 기준 한 종류만 집계 · '+q,()=>expect(quickMap(q)).toMatchObject({stats:{kind}}))

test('다른 지역·민감한 자료·미지원 자료와 복합 조건에 임의로 현재 화면 집계를 적용하지 않는다',()=>{
  for(const q of ['서울역 반경 1km 공사 통계','서울 전체 CCTV 분포','실시간 교통사고 통계','지난주 사고 건수','사고랑 공사 통계',
    '사고 통계 보내지 마','전화번호별 건물 분포','내 위치 기준 교통사고 통계','유동인구 통계','지적도 말고 건물 주제도 보고 싶어']){
    const value=quickMap(q)
    expect(value===undefined||'help' in value,q).toBe(true)
  }
  expect(quickMap('필지 평균은?')).toMatchObject({metric:{scope:'screen',metric:'mean'}})
  expect(quickMap('읍면동 경계 보고 싶어')).toMatchObject({theme:{theme:{name:'읍면동'}}})
  expect(quickMap('그린벨트 주제도 보고 싶어')).toMatchObject({theme:{theme:{name:'개발제한구역'}}})
})

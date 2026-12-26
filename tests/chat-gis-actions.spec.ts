import {test,expect} from '@playwright/test'
import {parseParcelsQuestion} from '../src/features/chat/parcelAnalysis'
import {quickMap} from '../src/features/chat/quickMap'
import {fixture,button} from './placeFixture'

test('면적 환산에서 제곱킬로미터와 거리 구간을 섞거나 제외 조건을 버리지 않는다',()=>{
  for(const unit of ['km²','km2','㎢','제곱킬로미터','제곱 킬로미터']){
    expect(parseParcelsQuestion('지도 중심 반경 700m 안에 0.003'+unit+' 이상 필지 평균 면적')).toEqual({
      scope:'center',radius:700,relation:'intersect',min:3000,metric:'mean'})
  }
  expect(parseParcelsQuestion('전체 0.35ha 이하 필지 개수')).toEqual({scope:'all',metric:'count',max:3500})
  for(const q of ['전체 2km 이하 필지 면적','전체 1.1.2㎢ 이상 필지 수','전체 0㎢ 이하 필지 수','전체 3㎢ 이하 1ha 이상 필지 개수',
    '현재 지도 1 0km² 이상 필지 수','현재 화면 2㎢ 미만인 필지 수'])expect(()=>parseParcelsQuestion(q),q).toThrow()
})

test('모호한 단위·반대 동작·다른 지역을 임의로 선택하지 않는다',()=>{
  for(const q of ['시군구 경계선을 내렸다가 올려 줘','공사 건수랑 CCTV도 집계해 줘','경기도 일대의 사고를 격자로 집계해 줘',
    '이 지도 위의 건물 수 말고 세대수만 세어 봐','지적도를 가리지 말고 보여줘','이 화면에 건물이 몇 층이야?',
    '공사 중인 곳이 몇 달째야?','이 화면의 사고는 작년에 몇 건 났어?','여기 필지 크기의 최댓값과 평균을 모두 계산해 줘',
    '지난주에 생긴 교통 통제 구간을 표시해 줘','이 화면에서 공사 현장 3개만 보여 줘','읍면동 경계 켜지 마세요',
    '지도에 건물 분포를 가려 줘','현재 화면에 공사가 몇 개나 몰려 있어','시군구 경계 내려 올려 줘']){
    const value=quickMap(q)
    expect(value===undefined||'help' in value,q).toBe(true)
  }
})

test('경계 주제도는 확인과 취소를 거치고 필지 면적 조건을 실제로 계산한다',async({page})=>{
  const {ask,last,terms}=await fixture(page)
  const review=page.getByRole('region',{name:'공간분석 조건 확인'})
  const visible=()=>page.getByRole('region',{name:'지적도·주제도 설정'}).getByRole('checkbox',{name:'읍면동',exact:true})
  const question='읍면동 경계선도 표시해 줄 수 있어?'
  await ask(question)
  await expect(review).toContainText('읍면동 켜기')
  await review.getByRole('button',{name:'취소',exact:true}).click()
  await ask('주제도 목록 열어줘')
  await expect(visible()).not.toBeChecked()
  await ask(question)
  await button(page,'분석 실행').click()
  await expect(visible()).toBeChecked()
  await ask('읍면동 경계 레이어 잠깐 내려 줘')
  await expect(review).toContainText('읍면동 끄기')
  await button(page,'분석 실행').click()
  await expect(visible()).not.toBeChecked()
  for(const [km,answer] of [['0.001','3개 중 3개'],['0.004','3개 중 0개']]){
    await ask('전체 '+km+'㎢ 이상인 필지 수')
    const check=page.getByRole('region',{name:'필지 분석 확인'})
    await check.getByRole('button',{name:'예제 필지 사용'}).click()
    await check.getByRole('button',{name:'분석 실행'}).click()
    await expect(last).toContainText(answer)
  }
  expect(terms).toEqual([])
})

test('모호한 경계의 선택지와 지도 통계 제안은 승인 전 조회하지 않는다',async({page})=>{
  await page.setViewportSize({width:390,height:844})
  let requests=0
  await page.route('**/map-config',r=>r.fulfill({status:404}))
  await page.route('**/map-layers?*',r=>{
    requests++
    return r.fulfill({json:{at:Date.now(),items:[
      {id:'1',kind:'work',name:'예제 공사',x:127,y:38},
      {id:'2',kind:'work',name:'범위 밖 예제',x:130,y:36},
      {id:'3',kind:'accident',name:'다른 종류 예제',x:127,y:38}
    ]}})
  })
  await page.goto('/#chat')
  const field=page.locator('#analysis-query')
  const ask=async(q:string)=>{await field.fill(q);await field.press('Enter')}
  await ask('구역 경계 좀 보여 줘')
  await expect(page.getByRole('button',{name:'시군구 경계 켜줘',exact:true})).toBeVisible()
  await expect(page.getByRole('region',{name:'공간분석 조건 확인'})).toBeHidden()
  await ask('현재 지도에서 도로 공사가 어느 곳에 몰려 있어요?')
  const check=page.getByRole('region',{name:'통계지도 조건 확인'})
  await expect(check).toContainText('도로 공사')
  expect(requests).toBe(0)
  await check.getByRole('button',{name:'통계지도에서 분석'}).click()
  const panel=page.locator('.stats-panel')
  await expect(panel.locator('[data-total]')).toHaveText('1')
  await expect(panel.getByLabel('공사',{exact:true})).toBeChecked()
  await expect(panel.getByLabel('밀집도 격자')).toBeChecked()
  expect(requests).toBeGreaterThan(0)
})

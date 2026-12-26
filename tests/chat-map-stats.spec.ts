import {test,expect} from '@playwright/test'
import {button,fixture} from './placeFixture'

test('짧은 집계 요청은 확인한 자료만 올려 사고와 공사를 분리하고 실제 화면 범위를 따른다',async({page})=>{
  await page.setViewportSize({width:390,height:844})
  const calls:string[]=[]
  await page.route('**/map-config',r=>r.fulfill({status:404}))
  await page.route('**/map-layers?*',r=>{
    calls.push(new URL(r.request().url()).search)
    return r.fulfill({json:{at:Date.now(),items:[
      {id:'a',kind:'accident',name:'가상 사고',x:127,y:38},
      {id:'b',kind:'accident',name:'먼 사고',x:130,y:36},
      {id:'c',kind:'work',name:'가상 공사',x:127,y:38},
      {id:'d',kind:'work',name:'가상 공사 2',x:127.00001,y:38}
    ]}})
  })
  await page.goto('/#chat')
  const q=page.locator('#analysis-query'),panel=page.locator('.stats-panel')
  const check=page.getByRole('region',{name:'통계지도 조건 확인'})
  const ask=async(s:string)=>{await q.fill(s);await q.press('Enter');await expect(check).toBeVisible({timeout:3500})}
  await ask('지금 보고 있는 지도에 교통사고 몇 건이야?')
  await expect(check).toContainText('교통사고')
  await expect(check).toContainText('현재 화면')
  expect(calls).toEqual([])
  await check.getByRole('button',{name:'취소',exact:true}).click()
  expect(calls).toEqual([])
  await ask('사고 분포 보여줘')
  await button(page,'통계지도에서 분석').click()
  await expect(panel.locator('[data-total]')).toHaveText('1')
  await expect(panel.getByLabel('사고',{exact:true})).toBeChecked()
  await expect(panel.getByLabel('공사',{exact:true})).not.toBeChecked()
  await expect(panel.getByLabel('작업 결과',{exact:true})).not.toBeChecked()
  await expect(panel.getByLabel('밀집도 격자')).toBeChecked()
  await button(page,'작업 도구로 돌아가기').click()
  await page.getByRole('button',{name:/AI 브리핑/}).click()
  await ask('공사 통계')
  await button(page,'통계지도에서 분석').click()
  await expect(panel.locator('[data-total]')).toHaveText('2')
  await expect(panel.getByLabel('사고',{exact:true})).not.toBeChecked()
  expect(calls.every(q=>q==='?layer=event')).toBe(true)
  expect(calls.length).toBeGreaterThan(0)
})

test('주제도를 말로 지정하고 뜻이 모호한 통계는 실행 전에 되묻는다',async({page})=>{
  const {ask,last,terms}=await fixture(page)
  await ask('지도에 그린벨트 주제도 보고 싶어')
  const review=page.getByRole('region',{name:'공간분석 조건 확인'})
  await expect(review).toContainText('개발제한구역',{timeout:3200})
  await button(page,'분석 실행').click()
  await expect(last).toContainText('개발제한구역')
  await ask('통계 좀 보여줘')
  await expect(last).toContainText('어떤 자료')
  await ask('필지 평균은?')
  const parcel=page.getByRole('region',{name:'필지 분석 확인'})
  await expect(parcel).toContainText('평균 면적')
  await parcel.getByRole('button',{name:'예제 필지 사용'}).click()
  await parcel.getByRole('button',{name:'분석 실행'}).click()
  await expect(last).toContainText('예제 필지')
  await expect(last).toContainText('평균 면적')
  expect(terms).toEqual([])
})

test('채팅으로 돌아가면 승인한 범주의 실제 건수와 자료 시각을 읽고 오류와 0건을 구별한다',async({page})=>{
  await page.setViewportSize({width:390,height:844})
  await page.route('**/map-config',r=>r.fulfill({status:404}))
  const at=Date.now()-36*3600000
  await page.route('**/map-layers?*',r=>r.request().url().includes('layer=camera')?r.abort():r.fulfill({
    json:{at,previous:true,items:[
      {id:'w1',kind:'work',name:'예제 공사',x:127,y:38},
      {id:'w2',kind:'work',name:'범위 밖',x:130,y:36}
    ]}
  }))
  await page.goto('/#chat')
  const ask=async(q:string)=>{
    const field=page.locator('#analysis-query')
    await field.fill(q)
    await field.press('Enter')
  }
  const panel=page.locator('.stats-panel')
  const last=page.locator('.conversation article').last()
  await ask('도로 공사 분포 보여줘')
  await button(page,'통계지도에서 분석').click()
  await expect(panel.locator('[data-total]')).toHaveText('1')
  await button(panel,'집계 결과와 함께 채팅으로').click()
  await expect(last).toContainText('도로 공사 1건')
  await expect(last).toContainText('이전 자료')
  await expect(last).toContainText('갱신 지연')
  await expect(last).toContainText('한국 시간')
  await ask('그래서 몇 건이었어?')
  await expect(last).toContainText('도로 공사 1건')
  await ask('그럼 사고는?')
  await button(page,'통계지도에서 분석').click()
  await expect(panel.locator('[data-total]')).toHaveText('0')
  await button(panel,'집계 결과와 함께 채팅으로').click()
  await expect(last).toContainText('교통사고 0건')
  await ask('그러면 CCTV는요?')
  await button(page,'통계지도에서 분석').click()
  await expect(panel.getByRole('alert')).toContainText('조회 실패')
  await button(panel,'집계 결과와 함께 채팅으로').click()
  await expect(last).toContainText('조회 실패')
  await expect(last).not.toContainText('0건')
  await button(page,'새 대화').click()
  await ask('그래서 몇 건이었어?')
  await expect(last).toContainText('직전 통계가 없습니다')
  await expect(page.getByRole('region',{name:'공간분석 조건 확인'})).toBeHidden()
  await expect(last).not.toContainText('도로 공사 1건')
  await expect(last).not.toContainText('조회 실패')
})

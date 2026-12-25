import {expect,test} from '@playwright/test'
import {batchDelay} from '../src/api/snapshot'

const hour=3600000
test('교통 갱신 지연은 자료별 주기와 마지막 정상 수집 시각으로 판단한다',()=>{
  const now=Date.UTC(2026,11,25)
  for(const [kind,hours] of [['map',6],['flow',24],['forecast',144]] as const){
    expect(batchDelay(now-hours*hour+1,kind,now)).toBe('')
    expect(batchDelay(now-hours*hour,kind,now)).toContain('갱신 지연')
    expect(batchDelay(now-9*24*hour,kind,now)).toContain('9일')
  }
  expect(batchDelay(0,'map',now)).toBe('')
})

for(const menu of [true,false])test((menu?'메뉴':'채팅')+'에서 실패와 정상 0건, 오래된 수집본, 복구를 구분한다',async({page})=>{
  let response=0
  await page.route('**/map-config',r=>r.fulfill({status:404}))
  await page.route('**/map-layers?*',r=>response===0?r.fulfill({status:503}):r.fulfill({json:{at:Date.now()-(response===1?216:0)*hour,items:[]}}))
  await page.goto(menu?'/#stats':'/#chat')
  const panel=page.locator('.stats-panel'),top=panel.locator('.overview')
  if(menu){
    await panel.getByLabel('작업 결과',{exact:true}).uncheck()
    await panel.getByLabel('사고',{exact:true}).check()
  }else{
    const q=page.locator('#analysis-query')
    await q.fill('사고 통계')
    await q.press('Enter')
    await page.getByRole('button',{name:'통계지도에서 분석'}).click()
  }
  await expect(panel.getByRole('alert')).toContainText('조회 실패')
  await expect(top.locator('[data-total]')).toHaveText('–')
  await expect(top).toContainText('조회 실패')
  response=1
  await panel.getByRole('button',{name:'다시 조회',exact:true}).click()
  await expect(top.locator('[data-total]')).toHaveText('0')
  await expect(top).toContainText('갱신 지연')
  await expect(top).toContainText('9일')
  response=2
  await panel.getByRole('button',{name:'수집본 다시 읽기'}).click()
  await expect(top).not.toContainText('갱신 지연')
  await expect(top.locator('[data-total]')).toHaveText('0')
})

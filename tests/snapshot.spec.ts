import {test,expect} from '@playwright/test'
import {batchTime,readSnapshot} from '../src/api/snapshot'
test('수집 시각은 한국 시간과 연월일을 포함하고 잘못된 자료는 거부',async()=>{
  expect(batchTime(Date.parse('2026-12-13T15:05:00Z'))).toBe('2026-12-14 00:05')
  for(const payload of [null,{at:0},{at:Date.now()+86400000},{at:Date.now(),items:'목록'}]){
    await expect(readSnapshot('/traffic?zone=seoul',async()=>Response.json(payload))).rejects.toThrow()
  }
})
test('수집본을 다시 읽을 때 서버가 중단되어도 이전 자료를 시각과 함께 유지',async({page})=>{
  let reads=0
  await page.route('**/map-config',r=>r.fulfill({status:404}))
  await page.route('**/map-layers?*',r=>{
    reads++
    return reads===1?r.fulfill({json:{at:Date.parse('2026-12-12T15:00:00Z'),items:[{id:'s1',kind:'safe',x:127,y:38,name:'안개'}]}}):r.fulfill({status:503})
  })
  await page.goto('/#stats')
  const panel=page.locator('.stats-panel')
  await panel.getByLabel('주의운전',{exact:true}).check()
  await expect(panel).toContainText('2026-12-13 00:00')
  await panel.getByRole('button',{name:'수집본 다시 읽기'}).click()
  await expect(panel.getByRole('alert')).toContainText('이전 자료')
  await expect(panel.locator('[data-layer="safe"] output')).toHaveText('1')
  expect(reads).toBe(2)
})

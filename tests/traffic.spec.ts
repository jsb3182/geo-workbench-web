import {test,expect} from '@playwright/test'

test('도로 정보 조회는 직접 누를 때만 실행하고 안개 자료에는 좌표를 보내지 않는다',async({page})=>{
  const sent:string[]=[]
  await page.route('http://127.0.0.1:18762/road-context',async route=>{
    const body=route.request().postDataJSON()
    sent.push(body.topic)
    if(body.topic==='fog')expect(Object.keys(body)).toEqual(['topic'])
    else expect(body.center).toHaveLength(2)
    const row=body.topic==='flow'?{road:'가온길',link:'111',speed:33,time:'2026-12-01 12:00'}:
      body.topic==='ice'?{road:'나루로',region:'가온시',km:1.2,point:[127,38],end:'기점'}:
      {road:'노을선',marker:'2~8',section:'노을교'}
    await route.fulfill({json:{count:1,items:[row]}})
  })
  await page.goto('./')
  await page.getByRole('button',{name:/AI 브리핑/}).click()
  await page.getByRole('button',{name:'최단거리 챗봇'}).click()
  const box=page.locator('aside')
  await box.getByText('교통소통과 결빙·안개 구간').click()
  expect(sent).toEqual([])
  await box.getByRole('button',{name:'교통소통'}).click()
  await expect(box).toContainText('33 km/h')
  await box.getByRole('button',{name:'안개취약'}).click()
  await expect(box).toContainText('노을교')
  await box.getByRole('button',{name:'상습결빙'}).click()
  await box.getByRole('button',{name:/나루로/}).click()
  expect(sent).toEqual(['flow','fog','ice'])
})

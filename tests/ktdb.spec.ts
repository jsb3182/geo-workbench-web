import {expect,test} from '@playwright/test'

test('KTDB 모드에서 출처와 연도를 구분하고 지점이 일치하지 않으면 결과를 폐기한다',async({page})=>{
  const sent:string[]=[]
  await page.route('http://127.0.0.1:18762/**',async route=>{
    const endpoint=new URL(route.request().url()).pathname
    sent.push(endpoint)
    const pair={origin:'가상시',destination:'나루군'}
    const info={nodes:40,links:100,areas:2,regions:[['가온시','새봄군'],['가상시','나루군']],example:'11에서 33까지 최단거리',report:'가상시에서 나루군까지 최단거리'}
    const result={...pair,meters:4500,previous:4300,table:'6-5',steps:[]}
    await route.fulfill({json:endpoint==='/ktdb-info'?info:result})
  })
  await page.goto('./')
  await page.getByRole('button',{name:/AI 브리핑/}).click()
  await page.getByRole('button',{name:'최단거리 챗봇'}).click()
  const drawer=page.locator('aside')
  await drawer.getByLabel('질문 해석 방식').selectOption('ktdb')
  await expect(drawer).toContainText('노드 40개')
  await drawer.getByLabel('조회 가능한 구간').selectOption('1')
  await expect(drawer.getByLabel('경로 질문')).toHaveValue('가상시에서 나루군까지 최단거리 알려줘')
  await drawer.locator('.primary').click()
  await expect(drawer).toContainText('4.5 km')
  await expect(drawer).toContainText('표 6-5')
  await drawer.getByLabel('경로 질문').fill('가상시에서 새봄시까지')
  await drawer.locator('.primary').click()
  await expect(drawer.locator('[role=alert]')).toBeVisible()
  await expect(drawer).not.toContainText('4.5 km')
  expect(sent).toEqual(['/ktdb-info','/ktdb-route','/ktdb-route'])
})

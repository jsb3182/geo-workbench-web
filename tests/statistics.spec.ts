import {test,expect} from '@playwright/test'
import {feature,xy} from '../src/core/geo'
import {summarize,tiles} from '../src/features/stats/statistics'

test('화면 경계·구멍·교차선을 판정하고 한 객체는 한 칸만 집계',()=>{
  const rows=[
    feature({type:'Point',coordinates:[127,38]}),
    feature({type:'LineString',coordinates:[[126,37.999],[128,37.999]]}),
    feature({type:'Polygon',coordinates:[[[126,37],[128,37],[128,39],[126,39],[126,37]],[[126.5,37.5],[126.5,38.5],[127.5,38.5],[127.5,37.5],[126.5,37.5]]]}),
    feature({type:'Point',coordinates:[127.01,38.01]})]
  const r=summarize([126.99,37.99,127.01,38.01],rows,[],'all',200)
  expect(r.hits.map(h=>h.id)).toEqual(['w0','w1','w3'])
  expect(r.cells.reduce((n,c)=>n+c.count,0)).toBe(3)
  expect(summarize([128.1,38,128.2,39],rows,[],'all',200).hits).toHaveLength(0)
})
test('반경 교차와 전체 포함을 구분하고 도형까지 거리를 계산',()=>{
  const rows=[feature({type:'LineString',coordinates:[xy([200030,600000]),xy([200300,600000])]}),
    feature({type:'Point',coordinates:xy([200050,600000])})]
  const box=[126.99,37.99,127.01,38.01]
  const r=summarize(box,rows,[],'intersect',100)
  expect(r.hits).toHaveLength(2)
  expect(r.hits[0].distance).toBeCloseTo(30,0)
  expect(summarize(box,rows,[],'within',100).hits.map(h=>h.id)).toEqual(['w1'])
})
test('전국 카메라 요청을 방지할 수 있도록 고정 권역만 열거',()=>{
  expect(tiles([126.8,37.3,127.2,37.7])).toEqual([159])
  expect(tiles([126.75,37.25,127.3,37.8])).toEqual([159,160,176,177])
  expect(tiles([0,0,1,1])).toEqual([])
})
test('통계지도에서 교통과 격자를 독립 토글하고 화면 이동 시 재집계',async({page})=>{
  let calls=0
  await page.route('**/map-layers?*',async route=>{
    expect(new URL(route.request().url()).search).toBe('?layer=event')
    calls++
    await route.fulfill({json:{at:Date.now(),items:[
      {id:'e1',kind:'accident',x:127,y:38,name:'시험 사고'},
      {id:'e2',kind:'work',x:127,y:38,name:'시험 공사',blocked:true},
      {id:'e3',kind:'work',x:130,y:36,name:'멀리 있는 공사'}]}})
  })
  await page.route('**/map-config',route=>route.fulfill({status:404}))
  await page.goto('/#stats')
  const panel=page.locator('.stats-panel')
  await expect(panel).toBeVisible()
  const check=(name:string)=>panel.getByRole('checkbox',{name,exact:true})
  await expect(panel.locator('[data-layer="result"] output')).toHaveText('3')
  await check('작업 결과').uncheck()
  await check('사고').check()
  await check('공사').check()
  await check('통제').check()
  await expect(panel.locator('[data-total]')).toHaveText('2')
  await check('사고').uncheck()
  await expect(panel.locator('[data-total]')).toHaveText('1')
  await check('밀집도 격자').uncheck()
  await expect(panel.locator('.ramp')).toHaveCount(0)
  const map=await page.locator('.map').boundingBox()
  if(!map)throw Error('지도 없음')
  await page.mouse.move(map.x+map.width*.85,map.y+map.height*.6)
  await page.mouse.down()
  await page.mouse.move(map.x+map.width*.15,map.y+map.height*.6,{steps:14})
  await page.mouse.up()
  await expect(panel.locator('[data-total]')).toHaveText('0')
  expect(calls).toBe(1)
})

test('모바일에서 격자 집계와 반경 분석을 전환하고 3D에서 일시 정지',async({page})=>{
  await page.setViewportSize({width:390,height:844})
  await page.route('**/map-config',route=>route.fulfill({status:404}))
  await page.goto('/#stats')
  const panel=page.locator('.stats-panel')
  await expect(panel).toBeVisible()
  await expect(page.locator('.grid-count').first()).toBeVisible()
  expect((await page.locator('.grid-count').allTextContents()).reduce((a,b)=>a+Number(b),0)).toBe(3)
  await panel.getByLabel('분석 범위').selectOption('within')
  await panel.getByLabel('버퍼 반경').fill('10')
  await expect(panel.locator('[data-total]')).toHaveText('0')
  await panel.getByLabel('분석 범위').selectOption('intersect')
  await expect(panel.locator('[data-total]')).toHaveText('1')
  await panel.getByRole('button',{name:'지도만 보기'}).click()
  await page.getByRole('button',{name:'3D',exact:true}).click()
  await expect(page.locator('.grid-count')).toHaveCount(0)
  await page.getByRole('button',{name:'통계지도',exact:true}).click()
  await expect(panel.locator('[data-total]')).toHaveText('1')
})
test('실패한 레이어에 0건을 표시하지 않고 다른 레이어 유지',async({page})=>{
  await page.route('**/map-config',route=>route.fulfill({status:404}))
  await page.route('**/map-layers?*',route=>route.fulfill({status:502}))
  await page.goto('/#stats')
  const panel=page.locator('.stats-panel')
  await panel.getByLabel('주의운전',{exact:true}).check()
  await expect(panel.getByRole('alert')).toContainText('주의운전 조회 실패')
  await expect(panel.locator('[data-layer="safe"] output')).toHaveText('–')
  await expect(panel.locator('[data-total]')).toHaveText('3')
})
test('예측 구간 목록은 공식 번호로 조회하고 지점 미확인 시 속도만 제공',async({page})=>{
  await page.route('**/map-config',route=>route.fulfill({status:404}))
  await page.route('**/its-sections.json',route=>route.fulfill({json:[{id:1,name:'경부고속도로',start:'양재IC',end:'안성IC'}]}))
  await page.route('**/map-layers?layer=forecast&section=1',route=>route.fulfill({json:{at:Date.now(),date:'20261213',hour:'15',main:80,detour:40}}))
  await page.goto('/#stats')
  const panel=page.locator('.stats-panel')
  await panel.getByLabel('교통예측',{exact:true}).check()
  await panel.getByLabel('예측 구간').selectOption('1')
  await expect(panel.locator('.forecasts')).toContainText('80 km/h')
  await expect(panel.locator('[data-total]')).toHaveText('3')
})

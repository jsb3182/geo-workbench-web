import {expect,test} from '@playwright/test'

test('보이는 통계지도만 버전을 확인해 고정된 범위의 변경분을 읽고 이전 응답을 거절한다',async({page})=>{
  const first=Date.now()-60000
  let at=first, reads=0,checks=0,offline=false,shown=true
  await page.route('**/map-config',r=>r.fulfill({status:404}))
  await page.route('**/map-layers?*',r=>{
    if(r.request().url().endsWith('layer=versions')){
      checks++
      return offline?r.fulfill({status:503}):r.fulfill({json:{event:[at,false],safe:[first,false],camera:[first,false]}})
    }
    reads++
    return r.fulfill({json:{at,previous:false,items:at>first?[{x:127,y:38,kind:'accident',name:'가상 사고',id:'event:0'}]:[]}})
  })
  await page.addInitScript(()=>{
    Object.defineProperty(document,'hidden',{configurable:true,get:()=>Boolean((window as any).hiddenTest)})
  })
  const update=async()=>{
    await page.evaluate(v=>{(window as any).hiddenTest=!v;document.dispatchEvent(new Event('visibilitychange'))},shown)
  }
  await page.goto('/#stats')
  const p=page.locator('.stats-panel')
  await p.getByLabel('작업 결과',{exact:true}).uncheck()
  await p.getByLabel('사고',{exact:true}).check()
  const n=p.locator('[data-total]')
  await expect(n).toHaveText('0')
  await update()
  await expect.poll(()=>checks,{timeout:2900}).toBe(1)
  expect(reads).toBe(1)
  at=first+1000
  shown=false
  await update()
  await page.waitForTimeout(310)
  expect(checks).toBe(1)
  shown=true
  await update()
  await expect(n).toHaveText('1')
  expect(reads).toBe(2)
  offline=true
  await update()
  await expect(p.getByRole('status').filter({hasText:'자동 갱신 확인 실패'})).toBeVisible()
  await expect(n).toHaveText('1')
  offline=false
  at=first
  await update()
  await expect.poll(()=>checks).toBe(4)
  await expect(n).toHaveText('1')
  expect(reads).toBe(2)
  at=first+1000
  await update()
  await expect(p.getByText(/자동 갱신 확인 실패/)).toHaveCount(0)
  await p.getByLabel('사고',{exact:true}).uncheck()
  await update()
  await page.waitForTimeout(300)
  expect(checks).toBe(5)
})

test('선택한 예측은 1분마다 기존 지점을 유지하고 속도만 갱신한다',async({page})=>{
  await page.clock.install()
  let n=0,external=0
  await page.route('**/map-config',route=>route.fulfill({status:404}))
  await page.route('**/req/search?*',route=>{external++;return route.abort()})
  await page.route('**/its-sections.json',route=>route.fulfill({json:[{id:1,name:'경부고속도로',start:'양재IC',end:'안성IC'}]}))
  const now=Date.now()-60000
  await page.route('**/map-layers?layer=forecast&section=1',route=>{
    n++
    return route.fulfill({json:{at:now+n,date:'20261213',hour:'15',main:80-n,detour:40}})
  })
  await page.goto('/#stats')
  const panel=page.locator('.stats-panel')
  await panel.getByLabel('교통예측',{exact:true}).check()
  await panel.getByLabel('예측 구간').selectOption('1')
  await expect(panel.locator('.forecasts')).toContainText('79 km/h')
  await page.clock.fastForward(60000)
  await expect(panel.locator('.forecasts')).toContainText('78 km/h')
  expect(external).toBe(0)
  expect(n).toBe(2)
})

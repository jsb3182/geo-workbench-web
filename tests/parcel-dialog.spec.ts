import {expect,test} from '@playwright/test'

test('필지 계산은 범위와 레이어를 확인한 뒤 실행하며 공개판은 로컬 컴퓨터에 접속하지 않는다',async({page})=>{
  const local:string[]=[]
  page.on('request',r=>{if(r.url().includes(':18762'))local.push(r.method())})
  await page.goto('./#chat')
  const q=page.getByLabel('공간분석 질문')
  const ask=async(s:string)=>{await q.fill(s);await q.press('Enter')}
  const run=page.getByRole('button',{name:'분석 실행',exact:true})
  const last=page.locator('.conversation article').last()
  await ask('전체 1,000㎡ 이상 필지 평균 면적')
  const panel=page.getByRole('region',{name:'필지 분석 확인'})
  await expect(panel).toContainText('평균 면적')
  await expect(page.locator('.conversation article')).toHaveCount(0)
  const demo=panel.getByRole('button',{name:'예제 필지 사용'})
  if(await demo.count())await demo.click()
  await page.setViewportSize({width:360,height:730})
  expect(await panel.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThan(2)
  await run.click()
  await expect(last).toContainText('3개 중 3개')
  await expect(last).toContainText('2,088.49 m²')
  await expect(last).toContainText('EPSG:5186')
  await ask('전체 4,000㎡ 이상 필지 수')
  await panel.getByRole('button',{name:'취소'}).click()
  await expect(page.locator('.conversation article')).toHaveCount(1)
  await ask('전체 필지 삭제하고 면적 합계')
  await expect(last).toContainText('지원하지 않습니다')
  await expect(run).toHaveCount(0)
  expect(local).toEqual([])
})

test('선택한 로컬 모델에 질문만 보내고 질문과 다른 조건은 거절한다',async({page})=>{
  let sent:unknown
  await page.route('**/spatial-intent',async r=>{
    sent=r.request().postDataJSON()
    await r.fulfill({json:{scope:'screen',metric:'sum'}})
  })
  await page.goto('./#chat')
  const q=page.getByLabel('공간분석 질문')
  await q.fill('전체 필지 수')
  await q.press('Enter')
  const demo=page.getByRole('button',{name:'예제 필지 사용'})
  if(await demo.count())await demo.click()
  await page.getByLabel('이 PC의 Qwen으로 조건 대조').check()
  expect(sent).toBeUndefined()
  await page.getByRole('button',{name:'분석 실행',exact:true}).click()
  await expect(page.locator('.conversation')).toContainText('조건이 질문과 다릅니다')
  expect(sent).toEqual({question:'전체 필지 수'})
})

test('업로드 도면의 필지를 골라 화면 기준으로 집계하고 속성은 전송하지 않는다',async({page})=>{
  await page.goto('./#snap')
  const requests:string[]=[]
  page.on('request',r=>{if(r.method()!=='GET'||r.url().includes('private-marker'))requests.push(r.method())})
  const features=[127,127.001].map(x=>({type:'Feature',properties:{비고:'private-marker'},
    geometry:{type:'Polygon',coordinates:[[[x,38],[x+.0005,38],[x+.0005,38.0005],[x,38.0005],[x,38]]]}}))
  await page.getByLabel('경계 파일').setInputFiles({name:'두필지.geojson',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({type:'FeatureCollection',features}))})
  await expect(page.locator('.snap')).toContainText('두필지.geojson')
  await page.getByRole('button',{name:/AI 브리핑/}).click()
  const q=page.getByLabel('공간분석 질문')
  await q.fill('전체 100㎡ 이상 필지 수')
  await q.press('Enter')
  await page.getByLabel('대상 레이어').selectOption({index:await page.locator('.review select option').count()-1})
  await expect(page.locator('.review select option:checked')).toContainText('두필지.geojson')
  await page.getByRole('button',{name:'분석 실행',exact:true}).click()
  await expect(page.locator('.conversation')).toContainText('두필지.geojson 2개 중 2개')
  await q.fill('현재 화면 필지 수')
  await q.press('Enter')
  await page.getByLabel('대상 레이어').selectOption({index:await page.locator('.review select option').count()-1})
  await page.getByRole('button',{name:'분석 실행',exact:true}).click()
  await expect(page.locator('.conversation article').last()).toContainText('현재 2D 화면에 닿는 면')
  expect(requests).toEqual([])
})
test('예제 지명은 지도 경계를 벗어나면 가리고 확인 중 키보드 초점을 유지한다',async({page})=>{
  await page.setViewportSize({width:1440,height:900})
  await page.goto('./#chat')
  await page.getByRole('button',{name:'예제',exact:true}).click()
  await page.locator('.map[data-ready=true]').waitFor()
  await expect.poll(()=>page.evaluate(()=>{
    const area=document.querySelector('.map')!.getBoundingClientRect()
    return [...document.querySelectorAll('.map .label')].filter(el=>{
      const b=el.getBoundingClientRect()
      return getComputedStyle(el).visibility==='visible'&&(b.left<area.left-1||b.right>area.right+1||b.top<area.top-1||b.bottom>area.bottom+1)
    }).length
  })).toBe(0)
  await page.getByRole('button',{name:'전체 1,000㎡ 이상 필지 수'}).click()
  await expect(page.getByText('분석 조건 확인',{exact:true})).toBeFocused()
  await page.getByRole('button',{name:'취소'}).click()
  await expect(page.getByLabel('공간분석 질문')).toBeFocused()
})

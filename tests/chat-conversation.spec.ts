import {gzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import {expect,test,type Page} from '@playwright/test'

async function openChat(page:Page){
  const leaked:string[]=[]
  const origin=new URL(test.info().project.use.baseURL!).origin
  page.on('request',req=>{
    const url=new URL(req.url())
    if((url.origin!==origin&&/^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname))||
       url.port==='18762'||/origin_span|place_span|requires_confirmation|목적지비공개/.test(decodeURI(url.search)+(req.postData()||'')))leaked.push(url.hostname)
  })
  await page.goto('./#chat')
  const input=page.getByLabel('공간분석 질문',{exact:true})
  const ask=async(q:string)=>{await input.fill(q);await input.press('Enter')}
  const last=page.locator('.conversation article').last()
  const approve=page.getByRole('button',{name:'분석 실행',exact:true})
  return {leaked,input,ask,last,approve}
}

test('대화로 거리 방식을 고르고 이전 지점의 반경을 조정한다',async({page})=>{
  const {ask,last,leaked}=await openChat(page)
  await ask('그럼 직선으로는?')
  await expect(last).toContainText('두 장소')
  await ask('서울역이랑 용산역 얼마나 떨어져 있어?')
  const review=page.getByRole('region',{name:'공간분석 조건 확인'})
  await expect(review).toContainText('서울역 → 용산역')
  await review.getByRole('button',{name:'직선거리',exact:true}).click()
  await expect(last).toContainText('직선거리 약 2.82 km')
  await ask('거기서 500미터만큼 원 그려줘')
  await expect(last).toContainText('직전 위치 기준 반경 500 m')
  await ask('그럼 1.5km로 바꿔 줘')
  await expect(last).toContainText('반경 1.5 km')
  await ask('지금 지도 한가운데 위경도가 어떻게 돼?')
  await expect(last).toContainText('EPSG:5186')
  await ask('그럼 직선으로는?')
  await expect(last).toContainText('두 장소')
  expect(leaked).toEqual([])
})

test('필지 후속 질문은 레이어와 면적 제한을 보존하고 취소하면 기존 집계를 유지한다',async({page})=>{
  const {ask,last,approve,leaked}=await openChat(page)
  await ask('필지 수')
  const first=page.getByRole('region',{name:'필지 분석 확인'})
  await expect(first).toContainText('레이어 전체')
  await first.getByRole('button',{name:'취소'}).click()
  await ask('전체 1000㎡ 이상 필지는 몇 개야?')
  const panel=page.getByRole('region',{name:'필지 분석 확인'})
  const demo=panel.getByRole('button',{name:'예제 필지 사용'})
  await expect(panel).toBeVisible()
  if(await demo.count())await demo.click()
  await approve.click()
  await expect(last).toContainText('필지 수 3개')
  await ask('그럼 평균은요?')
  await expect(panel).toContainText('1,000 m² 이상')
  await expect(panel).toContainText('평균 면적')
  await panel.getByRole('button',{name:'취소'}).click()
  await expect(last).toContainText('필지 수 3개')
  await ask('평균은?')
  await approve.click()
  await expect(last).toContainText('2,088.49 m²')
  expect(leaked).toEqual([])
})

test('모바일에서 OpenMausBot 경로와 필지 조건을 대조하고 승인한 계산만 실행한다',async({page})=>{
  await page.setViewportSize({width:360,height:760})
  const {ask,last,approve,leaked,input}=await openChat(page)
  const q='서울역에서 용산역까지 최단거리 알려줘'
  const args={origin_span:[0,3],destination_span:[6,9]}
  const data={intent:'shortest_path',adapter:'v0.4.1',arguments:args,requires_confirmation:true,calculated:false}
  const json=page.getByLabel('OpenMausBot 결과 JSON')
  const option=page.getByLabel('OpenMausBot 결과 대조',{exact:true})
  await option.check()
  await json.fill(JSON.stringify({...data,calculated:true}))
  await ask(q)
  await expect(page.getByRole('alert').filter({hasText:'조건 JSON'})).toBeVisible()
  await expect(approve).toHaveCount(0)
  await expect(input).toHaveValue(q)
  await json.fill(JSON.stringify(data))
  await input.press('Enter')
  const review=page.getByRole('region',{name:'공간분석 조건 확인'})
  await expect(review).toContainText('서울역 → 용산역')
  await expect(review).toContainText('OpenMausBot')
  await expect(page.locator('.conversation article')).toHaveCount(0)
  await review.getByRole('button',{name:'질문 수정'}).click()
  await expect(input).toHaveValue(q)
  await expect(option).not.toBeChecked()
  await option.check()
  await expect(json).toHaveValue('')
  await json.fill(JSON.stringify({intent:'parcels',adapter:'v0.5.0',arguments:{metric:'count',scope:'all'},requires_confirmation:true,calculated:false}))
  await ask('전체 필지 수')
  const panel=page.getByRole('region',{name:'필지 분석 확인'})
  await expect(panel).toContainText('OpenMausBot')
  const demo=panel.getByRole('button',{name:'예제 필지 사용'})
  if(await demo.count())await demo.click()
  await approve.click()
  await expect(last).toContainText('필지 수 3개')
  expect(await page.locator('.analyst').evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThan(2)
  expect(leaked).toEqual([])
})

test('선택한 사전 확인에서는 질문을 수정하고 반경을 다시 검토한다',async({page})=>{
  const {ask,input,last,approve,leaked}=await openChat(page)
  await page.getByLabel('실행 전 조건 확인',{exact:true}).check()
  await ask('서울역 반경 300m')
  const panel=page.getByRole('region',{name:'공간분석 조건 확인'})
  await expect(panel).toContainText('300 m')
  await panel.getByRole('button',{name:'질문 수정'}).click()
  await expect(input).toHaveValue('서울역 반경 300m')
  await ask('서울역 반경 700m')
  await expect(panel).toContainText('700 m')
  await approve.click()
  await expect(last).toContainText('서울역 기준 반경 700 m')
  expect(leaked).toEqual([])
})

test('불명확한 질문은 내용을 전송하지 않고 편집할 수 있는 분석 예문을 안내한다',async({page})=>{
  const {input,ask,last,leaked}=await openChat(page)
  await ask('목적지비공개 공간분석 해줘')
  await last.getByRole('button',{name:'반경 예문'}).click()
  await expect(input).toHaveValue('여기 반경 500m')
  await input.press('Enter')
  await expect(last).toContainText('반경 500 m')
  expect(leaked).toEqual([])
})

test('거리 재질문은 두 지점의 순서를 바꾸고 확인 후에만 도로 자료를 요청한다',async({page})=>{
  const {ask,last,approve,leaked}=await openChat(page)
  let loads=0
  const graph=new Uint32Array([2,2,12697070,12696480,3755470,3752980,0,1,2,1,0,31000,33000])
  const body=gzipSync(Buffer.from(graph.buffer))
  const sha256=createHash('sha256').update(body).digest('hex')
  await page.route('**/roads/index.json',async r=>{
    loads++
    await r.fulfill({json:{parts:1,size:graph.byteLength,sha256}})
  })
  await page.route('**/roads/0.bin?v=*',async r=>r.fulfill({body}))
  await ask('서울역이랑 용산역 사이 직선으로 얼마나 떨어져 있어?')
  await expect(last).toContainText('2.82 km')
  await page.getByLabel('실행 전 조건 확인',{exact:true}).check()
  await ask('반대로 차로 가면요?')
  await expect(page.getByRole('region',{name:'공간분석 조건 확인'})).toContainText('용산역 → 서울역')
  expect(loads).toBe(0)
  await approve.click()
  await expect(last).toContainText('도로 최단거리 3.3 km')
  expect(loads).toBe(1)
  expect(leaked).toEqual([])
})

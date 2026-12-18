import {expect,test} from '@playwright/test'
import {button,fixture} from './placeFixture'

test('도로망을 받지 못해도 직선거리 재질문은 방금 확정한 두 지점을 따른다',async({page})=>{
  const {ask,last,terms,leaks}=await fixture(page)
  let requests=0
  await page.route('**/roads/index.json',route=>{
    requests++
    return route.fulfill({status:503})
  })
  await ask('서울역에서 용산역까지 직선거리')
  await expect(last).toContainText('서울역 → 용산역')
  await ask('강남역에서 부산역까지 최단거리')
  await expect(last).toContainText('도로망')
  expect(requests).toBe(1)
  await ask('직선으로는?')
  await expect(last).toContainText('강남역 → 부산역')
  await expect(last).toContainText('직선거리 약')
  expect(requests).toBe(1)
  expect(terms).toEqual([])
  expect(leaks).toEqual([])
})

test('숨긴 통계 결과와 다른 도구의 표시를 넘어 챗봇에서 그린 반경을 다시 본다',async({page})=>{
  await page.route('**/map-config',r=>r.fulfill({json:{key:''}}))
  await page.goto('./#stats')
  await page.locator('.stats-panel').getByRole('checkbox',{name:'작업 결과',exact:true}).uncheck()
  const chat=page.getByRole('button',{name:/AI 브리핑/})
  const input=page.getByLabel('공간분석 질문',{exact:true})
  const answer=page.locator('.conversation article').last()
  const reveal=answer.getByRole('button',{name:'지도 보기',exact:true})
  const count=page.locator('.connection')
  await chat.click()
  await input.fill('서울역 반경 500m')
  await input.press('Enter')
  await expect(answer).toContainText('서울역 기준 반경 500 m')
  const area=(await answer.innerText()).match(/([\d,.]+) m²/)![1]
  await reveal.click()
  await expect(page.locator('main')).not.toHaveClass(/statistics/)
  await expect(count).toContainText('2개 객체')
  await button(page,'데이터 추출').click()
  await expect(count).toContainText('0개 객체')
  await chat.click()
  await reveal.click()
  await expect(count).toContainText('2개 객체')
  // 같은 수의 다른 도형으로 잘못 복원하는 경우도 확인한다.
  await chat.click()
  await input.fill('면적 합계')
  await input.press('Enter')
  await expect(answer).toContainText(area+' m² (')
})

test('인증 정보를 포함한 필지 질문은 원문을 남기거나 위치를 전송하지 않는다',async({page})=>{
  const {ask,q,terms,zones,leaks}=await fixture(page)
  const sent:string[]=[]
  page.on('request',r=>{
    if(/인증키|공백검사/.test(decodeURI(r.url())+(r.postData()||'')))sent.push(r.method())
  })
  const questions=['인증키 0000 반경 500m 필지 수','인증 키 공백검사 반경 500m 필지 수']
  for(const [i,question] of questions.entries()){
    await ask(question)
    const log=page.locator('.conversation')
    await expect(log).toContainText('민감한 정보')
    await expect(log).not.toContainText(i?'공백검사':'0000')
    await expect(q).toHaveValue('')
    await expect(page.getByRole('region',{name:'필지 분석 확인'})).toHaveCount(0)
    await expect(page.getByRole('region',{name:'공간분석 조건 확인'})).toHaveCount(0)
    await expect(page.locator('iframe[sandbox]')).toHaveCount(0)
  }
  expect(terms).toEqual([])
  expect(zones).toEqual([])
  expect(sent).toEqual([])
  expect(leaks).toEqual([])
})

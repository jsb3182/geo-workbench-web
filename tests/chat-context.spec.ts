import {test,expect} from '@playwright/test'
import {interpret,sensitive} from '../src/features/chat/chatPlan'
import {zones} from '../src/api/trafficZones'
import {button,fixture} from './placeFixture'

test('도심 이름과 장소를 구분해 교통 요청에 고정된 지역 코드만 사용한다',async({page})=>{
  for(const [zone,[name]] of Object.entries(zones)){
    expect(interpret(name+' 교통 상황 알려줘',{})).toMatchObject({plan:{tool:'traffic',zone}})
  }
  expect(interpret('서울역 주변 교통상황',{})).toMatchObject({plan:{tool:'traffic',a:'서울역'}})
  const {terms,ask,last,zones:requests}=await fixture(page)
  await page.getByLabel('실행 전 조건 확인',{exact:true}).check()
  await ask('부산 도심 교통 상황 어때?')
  await expect(page.getByRole('region',{name:'공간분석 조건 확인'})).toContainText('부산')
  expect(requests).toEqual([])
  await button(page,'분석 실행').click()
  await expect(last).toContainText('부산 도심')
  expect(terms).toEqual([])
  expect(requests).toEqual(['?zone=busan'])
})

test('부분 질문도 표현과 단위를 검사하고 이미 완성된 버퍼와 경로는 보존한다',()=>{
  expect(interpret('서울역에서 용산역까지 직선거리',{})).toMatchObject({plan:{tool:'line',a:'서울역',b:'용산역'}})
  expect(interpret('여기 반경 500m 버퍼',{})).toMatchObject({plan:{tool:'buffer',radius:500}})
  expect(interpret('강남역으로 가는 길',{})).toMatchObject({draft:{end:'강남역'}})
  for(const input of ['서울역에서 용산역까지 도보로','서울역에서 경유 강남역','500m 말고 1km','도착지 삭제','도착지 공유해 줘']){
    expect(()=>interpret(input,{}, {kind:'path',start:'서울역',method:''})).toThrow()
  }
  for(const input of ['인 증 키 비공개','api_key=<자료>','인증번호 1234','비밀 번호 알려줘','abc@example.invalid','토\u200b큰을 비공개로'])expect(sensitive(input)).toBe(true)
  for(const input of ['서울시청 반경 1,000m','제주 교통 소통','용산역 위치'])expect(sensitive(input)).toBe(false)
})

test('새 대화는 이전 요청을 중단하고 지연된 장소 응답과 이전 위치를 재사용하지 않는다',async({page})=>{
  const {terms,ask,last,release,q,dialog}=await fixture(page)
  await ask('지연역 위치')
  await expect.poll(()=>terms.length).toBe(1)
  await button(page,'새 대화').click()
  await expect(q).toBeEnabled()
  await ask('서울역 좌표')
  await expect(last).toContainText('126.970700')
  release()
  await ask('거기 좌표')
  await expect(last).toContainText('126.970700')
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('.conversation article')).toHaveCount(2)
  expect(terms).toEqual(['지연역'])
})

test('경로의 출발지와 도착지, 바로 전 위치를 따로 이어서 조회한다',async({page})=>{
  const {ask,last,terms}=await fixture(page)
  await ask('서울역에서 용산역까지 직선거리')
  await ask('출발지 좌표')
  await expect(last).toContainText('126.970700')
  await ask('도착지 좌표')
  await expect(last).toContainText('126.964800')
  await ask('거기 반경 500m')
  await expect(last).toContainText('직전 위치 기준 반경')
  expect(terms).toEqual([])
})

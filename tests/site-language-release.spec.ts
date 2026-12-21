import {test,expect} from '@playwright/test'
import {allowsModel,entry,interpret} from '../src/features/site/ask'

const route='침수 구역이 아까 그은 선을 몇 미터 덮을지 알려 줄래'
const edit='그 부분만 손보자'

test('그은 선은 침수된 경로이고 길이와 면적을 혼동하지 않는다',async()=>{
  for(const q of [route,'빗물에 그어 둔 선 중 얼마가 잠길까요','침수 구간과 그었던 선이 겹칠까',
    '지도에 선을 그어봤어요. 빗물이 걸친 길이는?','물에 잠긴 작도선 구간을 봐줘']){
    expect(await entry(q),q).toEqual({tab:'경로'})
    expect(await interpret(q,18,true),q).toEqual({tab:'경로'})
  }
  expect(await entry('산에 그은 선이야')).toBeUndefined()
  expect(await entry('침수된 해안선 주변 면적은?')).toEqual({tab:'강우'})
  expect(await entry('그은 선 근처 카페 검색')).toBeUndefined()
  expect(await entry('그은 선으로 통행해도 안전한가').catch(e=>e.message)).toContain('지원하지')
})

test('조망 질문의 건물 묘사와 실제 층수 조건을 구별한다',async()=>{
  for(const q of ['저층 상가 앞에서 바라보면 건너 산이 보일까','고층 아파트 너머로 바다가 보이나요',
    '초고층 건물이 시야를 가릴까']){
    expect(await entry(q),q).toEqual({tab:'조망'})
    expect(await interpret(q,18,true),q).toEqual({tab:'조망'})
  }
  for(const q of ['저층 상가 3층에서 산이 보일까','고층 건물을 5m 더 높이면 조망은',
    '한 층 높이면 시야가 좋아질까','저층 상가를 한 층 올리면 강이 보이나요',
    '저층 상가를 올리면 시야는','15층에서 조망 확인','지하층 침수 깊이가 궁금해']){
    await expect(interpret(q,18,true),q).rejects.toThrow(/대상|층수/)
  }
})

test('대상을 생략하고 수정해 달라고 하면 장소 검색이나 추론보다 먼저 묻는다',async()=>{
  let calls=0
  for(const q of [edit,'여기 그 지점만 고쳐 줘','저 부위는 살짝 손봐 볼까','이 부분은 조정해 줘','그 부분을 바꿔 주세요',
    '여기만 바꿀 수 있나요','저 구간을 조금 바꿀까요','그 지점만 옮길 수 있을까']){
    await expect(entry(q,{tab:'조망'}),q).rejects.toThrow(/어떤 대상/)
    await expect(interpret(q,18,true,async()=>{calls++;return '비교'}),q).rejects.toThrow(/어떤 대상/)
    expect(allowsModel(q),q).toBe(false)
  }
  expect(calls).toBe(0)
  expect(await entry('이 부분이 침수되면 어디까지 잠겨')).toEqual({tab:'강우'})
  expect(await entry('그 부분 근처 수선집 위치 찾아줘')).toBeUndefined()
  expect(await interpret('가상 건물을 2미터만 낮춰',18,true)).toEqual({tab:'비교',height:16})
})

test('침수 경로와 모호한 편집 요청은 방문자 확인 전에 분석·장소 조회를 시작하지 않는다',async({page})=>{
  const sent:string[]=[]
  await page.route('**/*',r=>{
    const req=r.request(),u=new URL(req.url())
    if(req.method()==='POST'||u.pathname.includes('/req/search'))sent.push(req.method())
    return ['127.0.0.1','localhost'].includes(u.hostname)?r.continue():r.abort()
  })
  await page.goto('./#chat')
  const message=page.locator('.conversation article').last()
  const editor=page.locator('#analysis-query')
  await editor.fill(route)
  await editor.press('Enter')
  await expect(message).toContainText('경로 분석을 열 수 있습니다')
  await expect(message.getByRole('button',{name:'부지 비교 분석 열기'})).toBeVisible()
  for(const request of [edit,'여기만 바꿀 수 있나요']){
    const count=await page.locator('.conversation article').count()
    await editor.fill(request)
    await editor.press('Enter')
    await expect(page.locator('.conversation article')).toHaveCount(count+1)
    await expect(message).toContainText('어떤 대상')
    await expect(message.getByRole('button',{name:'부지 비교 분석 열기'})).toHaveCount(0)
  }
  await expect(page.getByRole('region',{name:'부지 비교 분석'})).toHaveCount(0)
  expect(sent).toEqual([])
})

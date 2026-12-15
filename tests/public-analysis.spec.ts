import {test,expect} from '@playwright/test'
import {pathBetween} from '../src/features/roads/publicGraph'
import {understand} from '../src/features/chat/spatial'

test('공개 그래프에서 일방통행과 짧은 우회 경로, 범위 밖 위치를 구분한다',()=>{
  const g=new Uint32Array([3,3,12700000,12700100,12700200,3700000,3700000,3700000,0,2,3,3,1,2,2,900,2200,900])
  const result=pathBetween(g,[127,37],[127.002,37])
  expect(result.meters).toBe(180)
  expect(result.line).toHaveLength(3)
  expect(()=>pathBetween(g,[127.002,37],[127,37])).toThrow()
  expect(()=>pathBetween(g,[128,37],[127,37])).toThrow()
})

test('가장 가까운 고립 노드 대신 진출입이 가능한 다음 노드를 고른다',()=>{
  const g=new Uint32Array([4,1,12700000,12700010,12700990,12701000,3700000,3700000,3700000,3700000,0,0,1,1,1,2,9000])
  const route=pathBetween(g,[127,37],[127.01,37])
  expect(route.meters).toBe(900)
  expect(route.startGap).toBe(9)
  expect(route.endGap).toBe(9)
  expect(()=>pathBetween(g,[127.01,37],[127,37])).toThrow()
})

test('한국어 분석 요청의 의도와 범위를 검증한다',()=>{
  expect(understand('서울역에서 용산역까지 도로 최단거리 알려줘')).toMatchObject({tool:'route',a:'서울역',b:'용산역'})
  expect(understand('서울역에서 용산역까지 직선 거리')).toMatchObject({tool:'line'})
  expect(understand('강남역 주변 반경 1.5킬로미터')).toMatchObject({tool:'buffer',a:'강남역',radius:1500})
  expect(understand('이 주변 교통상황 좀 봐줘').tool).toBe('traffic')
  expect(understand('지금 보이는 폴리곤 면적 합계').tool).toBe('area')
  expect(()=>understand('여기 반경 -30m')).toThrow()
  expect(()=>understand('내일 날씨')).toThrow()
  expect(understand('서울특별시 중구 세종대로 110 좌표')).toMatchObject({tool:'position',a:'서울특별시 중구 세종대로 110'})
  expect(understand('서울역 → 용산역')).toMatchObject({tool:'route',a:'서울역',b:'용산역'})
  expect(understand('광화문역에서 종로3가역까지')).toMatchObject({tool:'route',b:'종로3가역'})
  expect(understand('서울역에서 반경 300m')).toMatchObject({tool:'buffer',a:'서울역',radius:300})
  expect(understand('서울특별시 중구 세종대로 110 주변 교통상황')).toMatchObject({tool:'traffic',a:'서울특별시 중구 세종대로 110'})
  expect(understand('서울역 주변 반경 500m 그려줘')).toMatchObject({tool:'buffer',a:'서울역'})
  expect(()=>understand('반경 500m 내 병원 찾아줘')).toThrow()
})

test('공개 챗봇은 로컬 서비스 없이 이전 장소를 이용하고 교통 조회에는 지역 코드만 전달한다',async({page})=>{
  const local:string[]=[]
  page.on('request',r=>{if(r.url().includes(':18762'))local.push(r.url())})
  await page.route('**/traffic?zone=*',async route=>{
    const url=new URL(route.request().url())
    expect([...url.searchParams.keys()]).toEqual(['zone'])
    await route.fulfill({json:{at:Date.now(),items:[{road:'가온대로',speed:41,time:'2026-12-01 09:20',link:'42'}],count:1}})
  })
  await page.goto('./#chat')
  const q=page.getByLabel('공간분석 질문')
  await q.fill('서울역에서 용산역까지 직선거리')
  await q.press('Enter')
  await expect(page.locator('.conversation')).toContainText('km')
  await q.fill('거기 반경 500m 그려줘')
  await q.press('Enter')
  await expect(page.locator('.conversation')).toContainText('500 m')
  const area=(await page.locator('.conversation article').last().innerText()).match(/([\d,.]+) m²/)![1]
  await q.fill('면적 합계')
  await q.press('Enter')
  await expect(page.locator('.conversation article').last()).toContainText(area+' m² (')
  await q.fill('서울역 주변 교통상황')
  await q.press('Enter')
  await expect(page.locator('.conversation')).toContainText('41 km/h')
  await expect(page.locator('.conversation')).not.toContainText('도심 도심')
  expect(local).toEqual([])
})

test('도움말과 제작자 페이지에서 출처와 소스에 접근한다',async({page})=>{
  await page.goto('./guides/chat/')
  await expect(page.getByRole('heading',{level:1})).toContainText('공간분석')
  await page.goto('./guides/about/')
  await expect(page.getByRole('link',{name:'jsb3182',exact:true})).toHaveAttribute('href','https://github.com/jsb3182')
  const github='https://github.com/jsb3182/'
  for(const path of ['gis_search_retry_2','geo-workbench-web','geo-workbench-backend','geo-workbench-ai',
    'geo-workbench-desktop','geo-workbench-infra','geo-workbench-ai/blob/main/spatial_samples.py',
    'geo-workbench-ai/blob/main/TRAINING.md#spatial']){
    await expect(page.locator('a[href="'+github+path+'"]')).toHaveCount(1)
  }
})

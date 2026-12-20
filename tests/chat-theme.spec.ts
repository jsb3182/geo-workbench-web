import {test,expect} from '@playwright/test'
import {themeCommand} from '../src/features/chat/themeCommand'
import {themes} from '../src/features/map/themes'
import {button,fixture} from './placeFixture'

test('87 확인한 주제도만 불투명도를 바꾸고 추가 WMS 조회나 키 전송이 없다',async({page})=>{
  await page.setViewportSize({width:1440,height:900})
  const {ask,last,terms,leaks}=await fixture(page)
  const calls:string[]=[]
  page.on('request',r=>{const u=new URL(r.url());if(u.pathname==='/req/wms')calls.push(u.searchParams.get('layers')||'')})
  const review=page.getByRole('region',{name:'공간분석 조건 확인'})
  await ask('지적도 불투명도 40%로 바꿔줘')
  await expect(review).toContainText('연속지적도')
  expect(calls).toHaveLength(0)
  await review.getByRole('button',{name:'취소',exact:true}).click()
  expect(calls).toHaveLength(0)
  await ask('지적도 불투명도 40%로 바꿔줘')
  await review.getByRole('button',{name:'분석 실행'}).click()
  await expect(last).toContainText('40%')
  await expect.poll(()=>calls.length).toBe(1)
  await ask('건물 켜줘')
  await expect.poll(()=>calls.length).toBe(2)
  await ask('주제도 목록 열어줘')
  const individual=page.getByRole('slider',{name:'연속지적도 불투명도',exact:true})
  await expect(individual).toHaveValue('40')
  await expect(page.getByRole('slider',{name:'건물 불투명도',exact:true})).toHaveValue('90')
  await individual.press('ArrowRight')
  await expect(individual).toHaveValue('45')
  await expect(page.locator('.theme-overlay img[src*="lp_pa_cbnd"]')).toHaveCSS('opacity','0.45')
  expect(calls).toHaveLength(2)
  expect(terms).toEqual([])
  expect(leaks).toEqual([])
})
test('87 공개용 주제도만 허용하고 다른 대상과 섞인 명령이나 비정상 수치는 거절한다',()=>{
  expect(themeCommand('건물 불투명도 65%')).toMatchObject({opacity:65,action:'on',theme:{name:'건물'}})
  for(const text of ['건물 불투명도 500%','지적도 불투명도 11%','지적도랑 건물 불투명도 55%','임의 레이어 불투명도 80%','건물 불투명도 60% 말고 50%'])
    expect(()=>themeCommand(text)).toThrow()
})

test('지적도·주제도 명령은 수동 목록의 같은 레이어 하나만 사용한다',()=>{
  for(const theme of themes){
    expect(themeCommand(theme.name+'을 지도에 표시해 줘')).toMatchObject({tool:'theme',action:'on',theme})
    expect(themeCommand(theme.name+' 좀 띄워 줘')).toMatchObject({tool:'theme',action:'on',theme})
    expect(themeCommand(theme.name+' 레이어 꺼 주세요')).toMatchObject({tool:'theme',action:'off',theme})
  }
  for(const q of ['지적도 보여줘','연속 지적도를 켜 줄래?','지도에 지적도 켜기']){
    expect(themeCommand(q)).toMatchObject({action:'on',theme:{data:'LP_PA_CBND_BUBUN'}})
  }
  expect(themeCommand('지구단위계획 꺼줘')).toMatchObject({action:'off',theme:{data:'LT_C_UPISUQ161'}})
  expect(themeCommand('개발제한구역을 켜 줘')).toMatchObject({action:'on',theme:{data:'LT_C_UD801'}})
  expect(themeCommand('시·군·구 경계 보여주세요')).toMatchObject({action:'on',theme:{name:'시군구'}})
  expect(themeCommand('주제도 목록 열어줘')).toMatchObject({action:'open'})
  expect(themeCommand('주제도 모두 끄기')).toMatchObject({action:'clear'})
})

test('복합·부정·불명확한 주제도 요청을 장소명으로 넘기지 않고 기존 공간 질문은 보존한다',()=>{
  for(const q of ['지적도','지적도는?','지적도 보여주지 마','지적도 꺼 주지 마','지적도 말고 건물 켜줘',
    '지적도와 관리지역 보여줘','지적도 켜고 서울역 찾아줘','지적도\n켜줘','주제도 켜줘','주제도 모두 켜줘',
    '레이어 삭제해줘','건물만 켜줘','시군구 경계 꺼줘 그리고 서울역 좌표','서울역 반경 500m 지적도 보여줘']){
    expect(()=>themeCommand(q),q).toThrow(/주제도/)
  }
  for(const q of ['서울역 위치 알려줘','서울시 도봉구청 찾아줘','여의도 보여줘','서울시도서관 위치','전체 필지 수',
    '서울역 반경 500m 필지 면적 합계','거기 좌표','지도 중심 좌표','강남역에서 시청역까지 직선거리']){
    expect(themeCommand(q),q).toBeUndefined()
  }
})

test('챗봇과 수동 패널이 선택을 공유하고 꺼진 지적도는 다시 요청하지 않는다',async({page})=>{
  await page.setViewportSize({width:1440,height:900})
  const {ask,last,terms,leaks}=await fixture(page)
  const calls:string[]=[]
  page.on('request',r=>{
    const u=new URL(r.url())
    if(u.pathname==='/req/wms')calls.push(u.searchParams.get('layers')||'')
  })
  const setting=page.getByRole('region',{name:'지적도·주제도 설정'})
  const row=(name:string)=>setting.getByRole('checkbox',{name,exact:true})
  await ask('지적도 켜고 서울역 찾아줘')
  await expect(last.locator('p').first()).toContainText('주제도')
  await ask('지적도 보여줘')
  await expect(last.locator('p').first()).toContainText('연속지적도')
  await expect.poll(()=>calls.length).toBe(1)
  await ask('주제도 목록 열어줘')
  await expect(row('연속지적도')).toBeChecked()
  await ask('지적도 켜줘')
  await expect(row('연속지적도')).toBeChecked()
  await row('지구단위계획').check()
  await expect.poll(()=>calls.length).toBe(2)
  await ask('지구단위계획 꺼줘')
  await expect(row('지구단위계획')).not.toBeChecked()
  await expect(row('연속지적도')).toBeChecked()
  await ask('도시지역 표시해줘')
  await expect(row('도시지역')).toBeChecked()
  await expect.poll(()=>calls.length).toBe(3)
  await ask('주제도 모두 끄기')
  await expect(setting.locator('input:checked')).toHaveCount(0)
  await expect(page.locator('.theme-overlay img')).toHaveCount(0)
  expect(calls).toEqual(['lp_pa_cbnd_bonbun,lp_pa_cbnd_bubun','lt_c_upisuq161','lt_c_uq111'])
  expect(terms).toEqual([])
  expect(leaks).toEqual([])
})

test('조건 확인과 취소를 거치며 작은 배율에서는 확대 안내만 한다',async({page})=>{
  await page.setViewportSize({width:1440,height:900})
  const {ask,last,terms}=await fixture(page)
  await button(page,'축소').click()
  await expect(page.locator('footer')).toContainText('줌 15.0')
  await page.getByLabel('실행 전 조건 확인',{exact:true}).check()
  const review=page.getByRole('region',{name:'공간분석 조건 확인'})
  const toggle=button(page,'지적도·주제도')
  await ask('건물 켜줘')
  await expect(review).toContainText('건물')
  await review.getByRole('button',{name:'취소',exact:true}).click()
  await expect(toggle).not.toContainText('확대 필요')
  await ask('지적도 보여줘')
  await expect(review).toContainText('연속지적도')
  await review.getByRole('button',{name:'분석 실행',exact:true}).click()
  await expect(last).toContainText('확대')
  await expect(page.locator('.theme-overlay img')).toHaveCount(0)
  await expect(toggle).toContainText('확대 필요')
  expect(terms).toEqual([])
})

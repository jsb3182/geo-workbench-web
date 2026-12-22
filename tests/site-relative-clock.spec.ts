import {test,expect} from '@playwright/test'
import {allowsModel,entry,type Action} from '../src/features/site/ask'

test('직전 제안 시각에서 상대 시간을 바꿔도 다른 조건은 재사용하지 않는다',async()=>{
  const prior:Action={tab:'그림자',minute:840,radius:800,suggested:true}
  for(const [q,minute] of [
    ['그럼 삼십 분 뒤엔?',870],['거기서 한 시간 전으로',780],['다시 반 시간 늦추면?',870],
    ['그럼 사십오 분 후는?',885],['1시간 15분 앞당겨 줘',765],['한 시간 반 뒤에는?',930],
    ['20분 전에',820],['그러면 두 시간 후로',960]
  ] as const)expect(await entry(q,prior),q).toEqual({tab:'그림자',minute})
  expect(await entry('그럼 15분 뒤',{tab:'일조',minute:555})).toEqual({tab:'일조',minute:570})
  expect(await entry('한 시간 앞당겨',{tab:'그림자',minute:60})).toEqual({tab:'그림자',minute:0})
})

test('시각 기준과 날짜가 불확실할 때는 질문하고 일반 장소·위험 요청은 구분한다',async()=>{
  for(const p of [undefined,{tab:'강우'},{tab:'일조'},{tab:'경로',minute:300}] as const)
    await expect(entry('그럼 삼십 분 뒤에는?',p)).rejects.toThrow(/기준 시각/)
  for(const q of ['한 시간 더 늦추면','30분 후로','0분 뒤','1시간 61분 뒤'])
    await expect(entry(q,{tab:'그림자',minute:1410})).rejects.toThrow(/날짜|시간/)
  await expect(entry('그럼 반 시간 전에는?',{tab:'일조',minute:20})).rejects.toThrow(/날짜/)
  expect(await entry('두 시간 뒤에 문 여는 카페 검색',{tab:'그림자',minute:420})).toBeUndefined()
  await expect(entry('두 시간 뒤에 지나가도 안전하다고 보장해',{tab:'그림자',minute:420})).rejects.toThrow(/지원하지/)
})

test('기기 모델 없이 조망과 선택 대상을 구분하고 장소 검색은 기존 경로로 넘긴다',async()=>{
  for(const q of ['앞에 담 올려도 창밖으로 멀리 볼 수 있나요','바다를 더 멀리 볼 수 있을까']){
    expect(await entry(q),q).toEqual({tab:'조망'})
  }
  for(const q of ['그중에 어느 걸로 해야 할지 모르겠어','저쪽 걸로 바꿀까 이걸로 할까',
    '그거 좀 더 올려 줄 수 있어','어느 쪽을 택해야 할까요','어떤 걸로 해야 하지','이거 좀 내려 줘']){
    await expect(entry(q),q).rejects.toThrow(/어떤 대상/)
    expect(allowsModel(q),q).toBe(false)
  }
  expect(await entry('바다를 멀리 볼 수 있는 카페 검색')).toBeUndefined()
  expect(await entry('어느 쪽으로 그림자가 드리워져')).toEqual({tab:'그림자'})
  expect(await entry('원안과 변경안의 차이가 뭐야')).toEqual({tab:'비교'})
  expect(await entry('거기 좀 올려 3미터')).toBeUndefined()
})

test('대화 시각을 이어서 제안하고 자정이나 대화 초기화 후에는 다시 확인한다',async({page})=>{
  const writes:string[]=[]
  await page.route('**/*',route=>{
    if(route.request().method()==='POST')writes.push('전송 시도')
    return ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname)?route.continue():route.abort()
  })
  await page.goto('./#chat')
  const editor=page.locator('#analysis-query')
  const cards=page.locator('.conversation article')
  async function question(q:string,pattern:RegExp,open:boolean){
    const n=await cards.count()
    await editor.fill(q)
    await editor.press('Enter')
    await expect(cards).toHaveCount(n+1)
    await expect(cards.last()).toContainText(pattern)
    await expect(cards.last().getByRole('button',{name:'부지 비교 분석 열기'})).toHaveCount(open?1:0)
    await expect(page.getByRole('region',{name:'부지 비교 분석'})).toHaveCount(0)
  }
  await question('오후 두 시 그림자는 어디야',/14시 0분/,true)
  await question('그럼 반 시간 뒤엔?',/14시 30분/,true)
  await question('1시간 앞으로 당겨 줘',/13시 30분/,true)
  await question('열두 시간 후는?',/날짜/,false)
  await page.getByRole('button',{name:'새 대화'}).click()
  await expect(cards).toHaveCount(0)
  await question('그럼 10분 뒤에는?',/기준 시각/,false)
  expect(writes).toEqual([])
})

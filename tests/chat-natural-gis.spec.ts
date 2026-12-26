import {expect,test} from '@playwright/test'
import {deviceAnswer} from '../src/features/chat/deviceDialogue'
import {freeQuestion} from '../src/features/chat/freeQuestion'
import {quickMap} from '../src/features/chat/quickMap'
import {roadQuestion} from '../src/features/chat/facilityRoads'
import type {Context} from '../src/features/chat/chatPlan'
import {button,fixture} from './placeFixture'

const ctx:Context={nearby:{center:{title:'부산역',point:[129.04,35.11]},items:[],term:'편의점',radius:700}}
test('현재 지도를 가리키는 표현과 종류·집계 동작을 구별한다',()=>{
  for(const [q,kind] of [
    ['혹시, 지금 화면에 보이는 건물이 모두 몇 동인지 알려 주실 수 있을까요?','building'],
    ['보고 있는 지도 안에 공사 중인 곳이 몇 군데나 돼?','work'],
    ['지금 이 화면에서 차 사고 난 곳들 분포 좀 볼 수 있을까?','accident'],
    ['현재 지도에서 씨씨티비가 어디에 몰려 있어요?','camera'],
    ['여기 통제 구간이 총 몇 개인가요?','block']
  ])expect.soft(quickMap(q),q).toMatchObject({stats:{kind,query:q}})
  expect.soft(quickMap('이 화면에 있는 땅은 한 필지당 평균 몇 제곱미터야?')).toMatchObject({metric:{scope:'screen',metric:'mean'}})
  expect.soft(quickMap('지금 보고 있는 지도에 지적도 좀 띄워 줄 수 있을까요?')).toMatchObject({theme:{action:'on',theme:{name:'연속지적도'}}})
})

test('주변 검색을 이어갈 때 이전 중심만 재사용하고 새 지명과 반경을 존중한다',()=>{
  for(const [q,near,radius] of [
    ['그럼 같은 곳에서 반경 1.5km 이내 약국도 찾아 줄래?', '약국',1500],
    ['이번에는 주변 카페도 좀 보여 주실래요?', '카페',700],
    ['아까 그 자리에서 800미터 안쪽에 있는 병원은?', '병원',800]
  ] as const){
    expect.soft(freeQuestion(q,ctx),q).toMatchObject({assembled:true,plan:{near,radius,selected:ctx.nearby!.center}})
    expect.soft(freeQuestion(q,{}),q).toHaveProperty('reply')
  }
  const fresh=freeQuestion('강남역 기준 1킬로 안쪽에 있는 약국 어딨어?',ctx)
  expect(fresh).toMatchObject({assembled:true,plan:{near:'약국',radius:1000,a:'강남역'}})
  expect(fresh).not.toHaveProperty('plan.selected')
})
test('기기 위치를 요청한 자동차 거리와 두 지점 사이 거리를 구분한다',()=>{
  expect.soft(roadQuestion('저기요, 제 위치에서 차로 제일 가까운 병원이 어딘지 알려 주실 수 있을까요?')).toMatchObject({term:'병원',radius:1000})
  expect(freeQuestion('용산역에서 서울역까지 차로 가려면 몇 킬로야?',{})).toMatchObject({plan:{tool:'route',a:'용산역',b:'서울역'}})
})

test('기간·이름·부정·복수 조건과 범위 오류는 임의 보정하지 않는다',()=>{
  for(const q of ['부산 공사 중인 곳이 몇 군데야?', '오늘 현재 화면에 건물 몇 동 있어?', '화면에 사고 말고 공사 분포 알려 줘',
    '오늘 공사랑 교통사고 통계','실시간 통제 구간 건수','지도에서 지적도 안 켜 줘도 돼','지도에서 공사 분포 보지 마']){
    const answer=quickMap(q)
    expect(answer===undefined||'help' in answer,q).toBe(true)
  }
  for(const q of ['내 위치 기준 걸어서 가까운 병원 알려 주실래요?', '내 위치에서 가까운 병원 찾지 말아 줘',
    '그럼 같은 곳에서 5.01km 약국도 찾아줘','그럼 같은 곳에서 1 5km 약국은?', '같은 곳에서 카페 말고 병원은?',
    '같은 곳에서 700m 안에 약국이랑 카페', '같은 곳에서 500m 이내 2km 약국도 찾아줘','아까 그 자리에서 약국 검색하고 내 연락처 알려줘']){
    expect(roadQuestion(q),q).toBeUndefined()
    let answer
    try{answer=freeQuestion(q,ctx)}catch{continue}
    expect.soft(answer,q).not.toHaveProperty('plan')
  }
})

test('모바일에서 지형과 화면 통계는 확인을 거치고 취소 시 검색하지 않는다',async({page})=>{
  await page.setViewportSize({width:390,height:844})
  const {ask,terms,last}=await fixture(page)
  await ask('혹시 여기 경사가 얼마나 가파른지 알려 줄 수 있을까요?')
  await expect(last).toContainText('지형 분석')
  await ask('지금 이 화면에서 건물이 다 합쳐 몇 동이야?')
  const stats=page.getByRole('region',{name:'통계지도 조건 확인'})
  await expect(stats).toContainText('건물')
  await stats.getByRole('button',{name:'취소',exact:true}).click()
  await ask('지금 이 지도에 그린벨트 좀 띄워 주실래요?')
  const review=page.getByRole('region',{name:'공간분석 조건 확인'})
  await expect(review).toContainText('개발제한구역')
  await button(page,'취소').click()
  expect(terms).toEqual([])
})

test('직전 통계지도를 이어서 다른 한 종류를 제안하고 다른 범위를 넘겨짚지 않는다',()=>{
  for(const [q,kind] of [['그럼 공사는?','work'],['이번엔 교통사고도?','accident'],['같은 화면에서 건물은요?','building']]){
    expect.soft(quickMap(q,true),q).toMatchObject({stats:{kind,query:q}})
    expect.soft(quickMap(q,false)??{},q).not.toHaveProperty('stats')
  }
  for(const q of ['그럼 부산 공사는?', '그럼 지난달 사고는?', '그럼 건물이랑 CCTV는?', '이번엔 사고 빼고 통제는?']){
    expect(quickMap(q,true)??{},q).not.toHaveProperty('stats')
  }
})

test('통계 화면에서 돌아와 항목만 바꿔 말해도 실행 전 다시 확인한다',async({page})=>{
  await page.route('**/map-config',r=>r.fulfill({status:404}))
  const calls:string[]=[]
  await page.route('**/map-layers?*',r=>{
    calls.push(new URL(r.request().url()).search)
    return r.fulfill({json:{at:Date.now(),items:[{id:'a',kind:'accident',name:'예시',x:127,y:38}]}})
  })
  await page.goto('/#chat')
  const q=page.locator('#analysis-query')
  await q.fill('사고 통계')
  await q.press('Enter')
  await button(page,'통계지도에서 분석').click()
  await expect(page.locator('.stats-panel [data-total]')).toHaveText('1')
  await button(page,'작업 도구로 돌아가기').click()
  await page.getByRole('button',{name:/AI 브리핑/}).click()
  const before=calls.slice()
  await q.fill('그럼 공사는?')
  await q.press('Enter')
  const stats=page.getByRole('region',{name:'통계지도 조건 확인'})
  await expect(stats).toContainText('도로 공사')
  await stats.getByRole('button',{name:'취소',exact:true}).click()
  expect(calls).toEqual(before)
})

test('새 표현을 화면·거리·이동 수단으로 구분하고 범위 밖 조건을 버리지 않는다',()=>{
  const stats='저기요, 지금 보는 화면에 공사 현장 몇 곳이나 있어요?'
  expect.soft(quickMap(stats)).toMatchObject({stats:{kind:'work'}})
  for(const q of ['지금 내 위치에서 걸어갈 수 있는 병원 찾아줘','내 위치에서 걸어가면 제일 가까운 대피소는?']){
    expect.soft(roadQuestion(q)).toBeUndefined()
    expect.soft(freeQuestion(q,{})).toMatchObject({reply:{text:expect.stringContaining('도보')}})
  }
  for(const radius of [50,51,750,4999,5000]){
    const q='대전역 기준으로 '+radius+'미터 이내의 약국 찾아 주세요'
    expect(freeQuestion(q,ctx)).toMatchObject({assembled:true,plan:{near:'약국',radius,a:'대전역'}})
    expect(freeQuestion('이번에는 같은 곳에서 '+radius+'m 이내의 카페는?',ctx))
      .toMatchObject({assembled:true,plan:{near:'카페',radius,selected:ctx.nearby!.center}})
  }
  for(const radius of [49,5001]){
    expect(()=>freeQuestion('대전역 기준으로 '+radius+'미터 이내의 약국 찾아 주세요',ctx)).toThrow()
    expect(freeQuestion('그럼 '+radius+'m 이내의 카페는?',ctx)).not.toHaveProperty('plan')
  }
  const fresh=freeQuestion('그럼 수원역 근처에서 카페 찾아 줘',ctx)
  expect(fresh).toMatchObject({assembled:true,plan:{a:'수원역',near:'카페'}})
  expect(fresh).not.toHaveProperty('plan.selected')
})

test('개방·영업 조건은 위치 조회나 기기 모델 제안으로 바뀌지 않는다',async()=>{
  let calls=0
  const model=async()=>{calls++;return '약국'}
  for(const [q,notice] of [
    ['이 근처에서 문 연 약국 있어?', '영업'],['주변에 지금 여는 카페는?', '영업'],
    ['현재 문을 연 병원 찾아 줘', '진료'],['열려 있는 대피소 어디야?', '개방'],
    ['가까운 약국 중 24시간 운영하는 데 있나요?', '영업']
  ]){
    expect(roadQuestion(q)).toBeUndefined()
    expect(freeQuestion(q,ctx)).toMatchObject({reply:{text:expect.stringContaining(notice)}})
    expect(await deviceAnswer(q,ctx,[],new AbortController().signal,model)).toMatchObject({reply:{text:expect.stringContaining(notice)}})
  }
  expect(calls).toBe(0)
})

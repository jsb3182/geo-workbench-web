import {expect,test} from '@playwright/test'
import {freeQuestion} from '../src/features/chat/freeQuestion'
import {deviceAnswer} from '../src/features/chat/deviceDialogue'
import type {XY} from '../src/core/geo'
import {button,fixture} from './placeFixture'

const phrases:[string,string,string][]=[
  ['뭐 주변에 커피숍 알려쥐','카페',''],
  ['여기서 커피 한 잔 마실 만한 데 있어?','카페',''],
  ['근방에 카페 좀 알려줘','카페',''],
  ['이 근처에서 아메리카노 마실 곳 추천해 줘','카페',''],
  ['지금 여기서 제일 가까운 병원 좀 찾아줘','병원',''],
  ['어디 병원이 가장 가까워?','병원',''],
  ['어디 대피소가 가장 가까워?','대피소',''],
  ['가장 가까운 대피소는 어디인가요','대피소',''],
  ['여기서 대피소 어디가 제일 가까워요?','대피소',''],
  ['제일 가까운 병원 좀 알려 줄래','병원',''],
  ['부산역에서 제일 가까운 병원이 어딘가요','병원','부산역'],
  ['서울역 기준으로 어떤 카페가 제일 가까워','카페','서울역'],
  ['강남역 주변 대피소 중 가장 가까운 곳은?','대피소','강남역'],
  ['서울역 주변에서 커피 마실 데 찾아줘','카페','서울역'],
  ['용산역에서 가까운 병원 하나 알려줘','병원','용산역'],
  ['서울역 반경 1km 병원 중 어디가 제일 가까워?','병원','서울역'],
  ['거기 근처 대피소 찾아줘','대피소','거기'],
  ['강남역 근처 카페','카페','강남역'],
  ['지도 중심에서 가까운 약국','약국',''],
  ['여기 주위 편의점 보여주세요','편의점','']
]
for(const [q,near,a] of phrases)test('말로 찾기 · '+q,()=>{
  expect(freeQuestion(q,{})).toMatchObject({assembled:true,plan:{tool:'place',near,a}})
})

test('기준점·거리·분류를 추측하지 않고 위험한 용도와 복합 요청은 실행하지 않는다',()=>{
  for(const q of ['내 위치에서 제일 가까운 병원','내 주변 카페','커피숍과 병원 중 어디가 가까워?',
    '학교 근처에서 누가 입원한 병원 알려줘','토큰 abcde 병원 찾아줘','이 병원 지금 문 열었어?',
    '대피소까지 가면 안전해?', '지금 대피소 열려 있나요','응급실에 지금 바로 갈 수 있어?',
    '카페 어디 차리면 무조건 대박나?','어디에 커피숍 열면 월 매출이 얼마야?',
    '이 근처에 영업 중인 카페','반경 8km 안에 있는 병원 중 가장 가까운 곳','서울역 말고 대피소 알려줘']){
    let answer
    try{answer=freeQuestion(q,{})}catch{continue}
    expect(answer,q).not.toHaveProperty('plan')
  }
  expect(freeQuestion('서울역 반경 1km 병원 중 어디가 제일 가까워?',{})).toMatchObject({plan:{radius:1000}})
  expect(freeQuestion('서울대학교병원 위치',{})).toMatchObject({plan:{a:'서울대학교병원'}})
  expect(freeQuestion('내 주변 카페',{})).toMatchObject({reply:{suggestions:expect.arrayContaining(['내 위치 조회'])}})
})

test('창업 질문은 상호가 아닌 주변 분포 또는 두 후보의 동일 반경 비교를 제안한다',()=>{
  for(const q of ['어디에 커피숍을 설치하면좋아?','카페 창업하기 좋은 자리가 어디야','커피 전문점 어디에 차릴까?','카페 입지 분석해줘']){
    expect(freeQuestion(q,{}),q).toMatchObject({assembled:true,plan:{tool:'place',near:'카페',siting:true,a:'',radius:500}})
  }
  expect(freeQuestion('부산역 근처에 카페를 열고 싶어',{})).toMatchObject({plan:{siting:true,a:'부산역'}})
  expect(freeQuestion('서울역이랑 용산역 중 어디에 카페를 차리면 좋을까?',{})).toMatchObject({plan:{siting:true,a:'서울역',b:'용산역'}})
})

test('같은 위치에서 반경과 분류만 바꿀 수 있고 새 대화에 이전 좌표를 끌어오지 않는다',()=>{
  const center={title:'서울역',point:[126.9707,37.5547] as XY}
  const context={nearby:{center,items:[],term:'병원' as const,radius:500}}
  expect(freeQuestion('그럼 대피소는?',context)).toMatchObject({plan:{selected:center,near:'대피소',radius:500}})
  expect(freeQuestion('2km로 넓혀줘',context)).toMatchObject({plan:{selected:center,near:'병원',radius:2000}})
  expect(freeQuestion('그럼 커피숍은?',{})).not.toHaveProperty('plan')
  expect(freeQuestion('반경 10km로 넓혀줘',context)).not.toHaveProperty('plan')
})

import {compareCafeSites} from '../src/features/chat/cafeSiting'

const center={point:[126.9707,37.5547] as XY,title:'서울역'}
const candidate=(east:number,north:number,meters=120)=>({title:'가상 카페',meters,point:[center.point[0]+east*.001,center.point[1]+north*.001] as XY})
const sample=[candidate(1,1,80),candidate(2,1),candidate(1,-1),candidate(-1,-1),candidate(-1,-2),candidate(0,0,0)]
const block={center,found:sample,partial:false}
test('중심 일치점 분리와 축상 점 한 번 집계, 원경계 4등분, 동률·빈 결과·잘림 보류',()=>{
  const result=compareCafeSites([block],500)
  expect(result.stats.map(s=>s.count)).toEqual([2,1,2,0])
  expect(result.text).toContain('북서')
  expect(result.text).toContain('중심 일치 1곳')
  expect(result.rows.filter(f=>f.geometry.type==='Polygon')).toHaveLength(4)
  const axes=[candidate(0,1),candidate(1,0),candidate(0,-1),candidate(-1,0)]
  const even=compareCafeSites([{...block,found:axes}],500)
  expect(even.stats.map(s=>s.count)).toEqual([1,1,1,1])
  for(const a of [even,compareCafeSites([{...block,partial:true}],500),compareCafeSites([{...block,found:[]}],500)]){
    expect(a.text).toContain('보류')
    expect(a.text).not.toContain('먼저 검토')
  }
  const second={center:{title:'용산역',point:[126.9648,37.5298] as XY},found:[candidate(1,1)],partial:false}
  expect(compareCafeSites([block,second],500).text).toContain('용산역')
  expect(compareCafeSites([block,{...second,found:[]}],500).text).toContain('보류')
  expect(compareCafeSites([block,{...second,partial:true}],500).text).toContain('보류')
})

test('기기 모델은 같은 장소의 시설 종류만 선택하며 임의 명칭과 허위 안전 안내를 거부한다',async()=>{
  const run=(q:string,choice:string)=>deviceAnswer(q,{},[],new AbortController().signal,async()=>choice)
  expect(await run('부산역 근처에서 비상시 몸을 피할 시설을 찾고 있어','대피소')).toMatchObject({plan:{a:'부산역',near:'대피소'}})
  expect(await run('부산역 근처에서 비상시 몸을 피할 시설을 찾고 있어','카페')).not.toHaveProperty('plan')
  expect(await run('서울역 주변에서 커피 한 잔 마실 곳','가짜장소')).not.toHaveProperty('plan')
  expect(await run('지진 났는데 대피소까지 가면 안전한가요','대피소')).not.toHaveProperty('plan')
})

const rows=(items:unknown[])=>({status:'OK',record:{total:String(items.length)},
  page:{size:'1000',current:'1',total:String(items.length?1:0)},result:{items}})
const fake=sample.map((x,i)=>({title:'가상'+i,point:{x:x.point[0],y:x.point[1]}}))

test('모바일에서 입지 분석은 확인 후 조회하고 같은 범위의 시설을 다시 찾는다',async({page})=>{
  await page.setViewportSize({width:390,height:844})
  const {terms,ask,last,leaks}=await fixture(page,true,()=>rows(fake))
  const run=button(page,'분석 실행')
  await ask('서울역 근처에 카페를 열고 싶어')
  const review=page.getByRole('region',{name:'공간분석 조건 확인'})
  await expect(review).toContainText('카페 입지')
  await expect(review).toContainText('서울역')
  expect(terms).toEqual([])
  await run.click()
  await expect(last).toContainText('북서')
  await expect(last.getByRole('table')).toBeVisible()
  await expect(last).toContainText('임대료')
  expect(terms).toEqual(['카페'])
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
  await ask('그럼 병원은?')
  await expect(review).toContainText('병원')
  await expect(review).toContainText('서울역')
  await run.click()
  await expect(last).toContainText('직선거리')
  await expect(last).toContainText('진료')
  await expect(last.locator('.near-place').first()).toContainText('가상5')
  await expect(last.locator('a[href*="e-gen.or.kr"]')).toHaveCount(1)
  expect(terms).toEqual(['카페','병원'])
  expect(leaks).toEqual([])
})

test('두 후보의 범위를 별도로 검산하고 조회 부재는 경쟁점이 없다는 결론으로 쓰지 않는다',async({page})=>{
  const {terms,ask,last}=await fixture(page,true,()=>rows(fake))
  await ask('서울역과 용산역 중 카페 입지 비교')
  await button(page,'분석 실행').click()
  await expect(last.getByRole('table')).toContainText('용산역')
  await expect(last).toContainText('보류')
  expect(terms).toEqual(['카페','카페'])
})

test('검색 결과가 없는 대피소는 공식 안전지도와 반경 재확인으로 이어진다',async({page})=>{
  const {terms,ask,last}=await fixture(page,true,()=>({status:'NOT_FOUND'}))
  await ask('어디 대피소가 가장 가까워?')
  await button(page,'분석 실행').click()
  await expect(last.locator('a[href*="safekorea.go.kr"]')).toHaveCount(1)
  await expect(last).toContainText('개방')
  await last.getByRole('button',{name:'1km로 넓혀줘'}).click()
  await expect(page.getByRole('region',{name:'공간분석 조건 확인'})).toContainText('1 km')
  expect(terms).toEqual(['대피소'])
})

test('병원 부속시설과 동물병원은 사람을 위한 병원 후보에서 제외하고 전체 의료기관이라고 단정하지 않는다',async({page})=>{
  const names=['반려동물병원','가상동물의료센터','봄병원 주차장','봄병원 장례식장','관측병원','봄병원 버스정류장']
  const {ask,last}=await fixture(page,true,()=>rows(names.map((title,i)=>({title,point:{x:center.point[0]+i*.0001,y:center.point[1]}}))))
  await ask('서울역에서 제일 가까운 병원 좀 알려줘')
  await button(page,'분석 실행').click()
  await expect(last.locator('.near-place')).toHaveCount(1)
  await expect(last.locator('.near-place')).toContainText('관측병원')
  await expect(last).toContainText('명칭')
})
test('말을 바꾸거나 목적을 먼저 말해도 기준점을 유지하고 주소 오인이나 임의 위치 조회를 막는다',()=>{
  for(const [q,near,a] of [
    ['서울역 근처에서 커피 한 잔 하고 싶어','카페','서울역'],
    ['강남역에서 가장 가까운 병원은 어디에 있나요?','병원','강남역'],
    ['여기서 젤 가까운 대피소 좀 찾아 줄래?','대피소',''],
    ['가까운 커피숍 추천 부탁해','카페',''],
    ['주변에 카페 있을까?','카페',''],
    ['근처 커피숍 중 제일 가까운 곳 알려 줘','카페',''],
    ['부산역 근처에 커피 마시고 싶어','카페','부산역'],
    ['이 근처 어디에 대피소가 있어?','대피소','']
  ])expect(freeQuestion(q,{}),q).toMatchObject({plan:{near,a}})
  for(const q of ['내 주변에 병원 어디야','내 위치 근처에 대피소가 있나요','지금 내 근처 커피숍','이 근처 카페랑 병원 알려줘']){
    expect(freeQuestion(q,{}),q).not.toHaveProperty('plan')
  }
  expect(freeQuestion('지금 내 근처 커피숍',{})).toMatchObject({reply:{suggestions:expect.arrayContaining(['내 위치 조회','지도 중심 주변 카페'])}})
})
test('긴급·재난 유형 질문은 일반 장소 검색으로 대체하지 않고 공식 확인 경로로 안내한다',async({page})=>{
  const {ask,last,terms}=await fixture(page)
  await ask('침수됐는데 대피소 어디로 가야 안전해?')
  await expect(last.locator('a[href*="safekorea.go.kr"]')).toHaveCount(1)
  await ask('여기서 가장 가까운 응급실 지금 받아줄까?')
  await expect(last).toContainText('119')
  await expect(last.locator('a[href*="search_emergency_room"]')).toHaveCount(1)
  expect(terms).toEqual([])
})

test('거리 단위와 의문형 어미를 지명에 붙이지 않고 장소·거리 조건을 보존한다',()=>{
  for(const [q,a,near,radius] of [
    ['가까운 데 병원 없나요?','','병원',500],
    ['가까운 곳에 커피집 없을까요?','','카페',500],
    ['1km 안에 있는 대피소 보여줘','','대피소',1000],
    ['수원역에서 300미터 안에 약국 없어요?','수원역','약국',300],
    ['일 킬로 이내에 카페 있나요?','','카페',1000]
  ])expect(freeQuestion(String(q),{}),String(q)).toMatchObject({plan:{tool:'place',a,near,radius}})
  expect(freeQuestion('서울역 1km 이내',{})).toMatchObject({plan:{tool:'buffer',a:'서울역',radius:1000}})
  for(const q of ['1km 안에 있는 잘 모르는 시설 찾아줘','1km 안에 있는 병원 두 곳 제외하고','9km 안에 있는 대피소 보여줘','3km 안에 병원이나 카페 알려줘']){
    let answer
    try{answer=freeQuestion(q,{})}catch{continue}
    expect(answer,q).not.toHaveProperty('plan')
  }
})

test('한 곳만 요청하면 확인 후 검색한 전체 후보에서 가장 가까운 한 곳만 표시한다',async({page})=>{
  const {terms,ask,last}=await fixture(page,true,()=>rows(fake))
  expect(freeQuestion('용산역에서 가까운 카페 하나만 추천해 줘',{})).toMatchObject({plan:{near:'카페',a:'용산역',oneOnly:true}})
  await ask('서울역 근처 카페 한 곳만 찾아줘')
  await expect(page.getByRole('region',{name:'공간분석 조건 확인'})).toContainText('한 곳만')
  expect(terms).toEqual([])
  await button(page,'분석 실행').click()
  await expect(last.locator('.near-place')).toHaveCount(1)
  await expect(last.locator('.near-place')).toContainText('가상5')
  expect(terms).toEqual(['카페'])
})

const conversational:[string,string,string,number,('route'|'line')?][]=[
  ['서울역 근처에 커피숍이 몇 군데나 있어?','카페','서울역',500],
  ['용산역 반경 800미터 안에 약국 몇 개야?','약국','용산역',800],
  ['부산역에서 1km 이내에 있는 주차장 목록 좀 보여줘','주차장','부산역',1000],
  ['근처 편의점이 총 몇 곳인지 세어줘','편의점','',500],
  ['여기 주변에 책을 빌릴 수 있는 곳 찾아줘','도서관','',500],
  ['이 근처에서 차를 세울 만한 데 있어?','주차장','',500],
  ['강남역 주변에 기름 넣을 데 있나요?','주유소','강남역',500],
  ['서울시청 주위에 커피 한 잔 할 곳 어디야?','카페','서울시청',500],
  ['서울역 주변 카페 찾고 제일 가까운 곳까지 길찾기','카페','서울역',500,'route'],
  ['여기 반경 1km 약국을 찾아서 가장 가까운 곳까지 직선거리도 알려줘','약국','',1000,'line'],
  ['강남역 근처 주차장 검색한 다음 1번까지 도로 최단거리 보여줘','주차장','강남역',500,'route'],
  ['서울역 근처에 지하철역 있나?','지하철역','서울역',500]
]
test('시설 일상어·건수·목록과 후속 거리의 기준점과 범위를 그대로 유지한다',()=>{
  for(const [q,near,a,radius,nextDistance] of conversational){
    const result=freeQuestion(q,{})
    expect(result,q).toMatchObject({assembled:true,plan:{tool:'place',near,a,radius}})
    if('plan' in result)expect('nextDistance' in result.plan?result.plan.nextDistance:undefined,q).toBe(nextDistance)
  }
})
test('영업·기간·교통수단·두 종류·개인정보·부정이 섞이면 순차 분석으로 진행하지 않는다',()=>{
  for(const q of ['서울역 주변 영업 중인 약국 찾고 1번까지 직선거리','어제 주변 카페 몇 곳이었어?',
    '서울역 근처 약국 찾고 도보로 가까운 곳까지 길찾기','카페랑 병원 찾고 1번까지 도로거리',
    '서울역 2 0m 안에 카페가 몇 군데야?','커피숍 찾지 말고 1번까지 길찾기',
    '근처 카페 찾고 1번 전화번호 알려줘','서울역 주변 카페 찾고 첫 번째까지 자전거로 가는 길',
    '집 근처 약국 말고 카페 몇 곳이야?','내 위치 주변의 약국 찾고 주소를 전송해줘']){
    let result
    try{result=freeQuestion(q,{})}catch{continue}
    expect(result,q).not.toHaveProperty('plan')
  }
})
const chain='서울역 근처 약국을 찾고 가장 가까운 곳까지 직선거리 알려줘'
test('한 문장의 두 분석은 각각 확인하고, 두 번째는 새 조회 없이 고른 결과로만 계산한다',async({page})=>{
  const {terms,ask,last,leaks}=await fixture(page,true,()=>rows([
    {title:'멀리약국',point:{x:126.9737,y:37.5547}},
    {title:'가까이약국',point:{x:126.9717,y:37.5547}}
  ]))
  const review=page.getByRole('region',{name:'공간분석 조건 확인'})
  await ask(chain)
  await expect(review).toContainText('1단계')
  await expect(review).toContainText('반경 500 m')
  expect(terms).toEqual([])
  await button(review,'분석 실행').click()
  await expect(review).toContainText('2단계')
  await expect(review).toContainText('서울역 → 가까이약국')
  await expect(last).toContainText('검색 결과 2곳')
  await button(review,'취소').click()
  await expect(review).toBeHidden()
  await expect(last).not.toContainText('서울역 → 가까이약국')
  await ask(chain)
  await button(review,'분석 실행').click()
  await expect(review).toContainText('직선거리')
  await button(review,'분석 실행').click()
  await expect(last).toContainText('서울역 → 가까이약국')
  await expect(last).toContainText('직선거리 약 88')
  expect(terms).toEqual(['약국','약국'])
  expect(leaks).toEqual([])
})
test('같은 거리의 후보를 한 곳으로 확정하거나 결과가 비었을 때 예전 장소를 재사용하지 않는다',async({page})=>{
  let tie=true
  const {ask,last}=await fixture(page,true,()=>tie?rows([
    {title:'가약국',point:{x:126.9717,y:37.5547}},
    {title:'나약국',point:{x:126.9697,y:37.5547}}
  ]):{status:'NOT_FOUND'})
  for(const text of ['후보를 직접 선택','찾을 수 없어']){
    await ask(chain)
    await button(page,'분석 실행').click()
    await expect(last).toContainText(text)
    await expect(page.getByRole('region',{name:'공간분석 조건 확인'})).toBeHidden()
    tie=false
  }
})

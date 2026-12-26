import {test,expect,type Page} from '@playwright/test'
import {gzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import {fixture,button} from './placeFixture'

// 장소 A는 직선으로 가까우나 도로 우회 때문에 B보다 멀다. 방향 없는 가상 선은 쓰지 않는다.
async function setup(page:Page,mode='ok'){
  let requests=0
  const graph=mode==='disconnected'?new Uint32Array([5,2,12700000,12700000,12700000,12700000,12700000,
    3700000,3699960,3700100,3700200,3700300,0,1,2,2,2,2,2,3,4100,2700]):new Uint32Array([4,3,12700000,12700000,12700000,12700000,3700000,3700100,3700200,3700300,
    0,2,2,3,3,1,2,1,8700,2400,1900])
  const station=['station','six','many'].includes(mode)
  if(station){
    // 서울역 내장 기준점으로 시험 도로망과 시설을 함께 평행 이동한다.
    for(let i=2;i<6;i++){graph[i]-=2930;graph[i+4]+=55470}
  }
  const data=gzipSync(Buffer.from(graph.buffer))
  await page.route('**/roads/index.json',r=>{requests++
    return mode==='failed'?r.abort():r.fulfill({json:{parts:1,size:data.length,sha256:createHash('sha256').update(data).digest('hex')}})})
  await page.route('**/roads/0.bin?*',r=>r.fulfill({body:data}))
  await page.addInitScript(m=>{
    const w=window as any
    w.calls=0
    Object.defineProperty(navigator,'geolocation',{value:{getCurrentPosition(ok:Function,fail:Function,opts:PositionOptions){
      w.calls++
      if(!opts||opts.maximumAge!==0)throw Error()
      const reply=()=>ok({coords:{longitude:127.0000123,latitude:37.0000123,accuracy:m==='poor'?3000:12},timestamp:Date.now()})
      if(m==='denied')fail({code:1})
      else if(m==='slow')w.releaseFix=reply
      else reply()
    }}})
  },mode)
  const state=await fixture(page,true,term=>{
    const crowded=mode==='many'&&term==='카페'
    const names=crowded?Array.from({length:91},(_,i)=>'후보'+i):mode==='six'?['가','나','다','라','마','바']:['가','나','다']
    const items=names.map((name,i)=>{
      const offset=mode==='six'&&i===5?0.002:crowded||mode==='six'?0.001+i*0.00004:(i+1)*0.001
      return {title:name+term,point:{x:station?126.9707:127,y:(station?37.5547:37)+offset}}
    })
    return {status:'OK',record:{total:String(items.length)},page:{size:'1000',current:'1',total:'1'},result:{items}}
  })
  const calls=()=>page.evaluate(()=>(window as any).calls)
  return {...state,calls,requests:()=>requests}
}

test('출발점이 바뀌어야 닿는 더 짧은 후보는 시설 비교와 지도에서 제외한다',async({page})=>{
  const {ask,last}=await setup(page,'disconnected')
  await ask('내 위치 근처 병원')
  await button(page,'내 위치 확인').click()
  await button(page,'시설 조회 및 도로 비교').click()
  await expect(last.locator('.road-choice')).toHaveCount(1)
  await expect(last.locator('.road-choice')).toContainText('가병원')
  await expect(last).toContainText('전체 최단 판단은 보류')
})

test('내 위치를 한번 확인하고 외부 조회 승인 뒤 실제 워커의 최단거리로 순서를 바꾸고 경로를 표시한다',async({page})=>{
  await page.setViewportSize({width:390,height:844})
  const {ask,calls,terms,requests,last,leaks}=await setup(page)
  await ask('내 위치에서 가장 가까운 병원은 어디야?')
  await expect(button(page,'내 위치 확인')).toBeVisible({timeout:3000})
  expect(await calls()).toBe(0)
  await button(page,'내 위치 확인').click()
  const review=page.getByRole('region',{name:'내 위치 도로 비교'})
  await expect(review).toContainText('12 m')
  await expect(review).toContainText('브이월드')
  await expect(review).not.toContainText('127.0000123')
  expect(terms).toEqual([])
  expect(requests()).toBe(0)
  await button(page,'시설 조회 및 도로 비교').click()
  const choices=last.locator('.road-choice')
  await expect(choices).toHaveCount(2)
  await expect(choices.first()).toContainText('나병원')
  await expect(choices.first()).toContainText('240 m')
  await expect(choices.last()).toContainText('430 m')
  await expect(choices.first()).toHaveAttribute('aria-pressed','true')
  await expect(last).toContainText('다병원')
  await expect(last).toContainText('보류')
  await expect(last).toContainText('119')
  await expect(last).toContainText('OpenStreetMap')
  await expect(last).not.toContainText('127.0000123')
  await choices.last().click()
  await expect(choices.last()).toHaveAttribute('aria-pressed','true')
  await expect(page.locator('.connection')).toContainText('3개 객체')
  expect(requests()).toBe(1)
  expect(terms).toEqual(['병원'])
  expect(await calls()).toBe(1)
  expect(leaks).toEqual([])
  await button(page,'새 대화').click()
  await expect(page.locator('.road-choice')).toHaveCount(0)
  await expect(page.locator('.connection')).not.toContainText('3개 객체')
})

for(const mode of ['denied','poor','slow','cancel','failed'])test('대피소 · 위치 오류와 취소 시 직선으로 대체하거나 자동 전송하지 않는다 · '+mode,async({page})=>{
  const {ask,terms,calls,requests}=await setup(page,mode)
  await ask('지금 내 위치 기준으로 제일 가까운 대피소 도로 경로 알려줘')
  await button(page,'내 위치 확인').click({timeout:3500})
  const review=page.getByRole('region',{name:'내 위치 도로 비교'})
  if(mode==='denied'||mode==='poor')await expect(review.getByRole('alert')).toContainText(mode==='poor'?'오차':'권한')
  if(mode==='slow'||mode==='cancel'){
    if(mode==='cancel')await expect(button(page,'시설 조회 및 도로 비교')).toBeEnabled()
    await review.getByRole('button',{name:'취소',exact:true}).click()
    if(mode==='slow')await page.evaluate(()=>(window as any).releaseFix())
    await expect(review).toHaveCount(0)
  }
  if(mode==='failed'){
    await button(page,'시설 조회 및 도로 비교').click()
    await expect(review.getByRole('alert')).toContainText('도로망')
  }
  await expect(page.locator('.road-choice')).toHaveCount(0)
  expect(await calls()).toBe(1)
  expect(terms).toEqual(mode==='failed'?['대피소']:[])
  expect(requests()).toBe(mode==='failed'?1:0)
})

test('두 시설 중 한 가지를 선택하면 위치 확인을 새로 묻고 오래된 위치는 재사용하지 않는다',async({page})=>{
  const {ask,calls,terms,requests,last}=await setup(page)
  await ask('내 위치 기준으로 가장 가까운 병원이나 대피소가 어디야?')
  await expect(last).toContainText('어떤 종류')
  await last.getByRole('button',{name:'내 위치 근처 대피소'}).click({timeout:3200})
  expect(await calls()).toBe(0)
  await button(page,'내 위치 확인').click()
  await expect(button(page,'시설 조회 및 도로 비교')).toBeVisible()
  await page.evaluate(()=>{const time=Date.now()+121000;Date.now=()=>time})
  await button(page,'시설 조회 및 도로 비교').click()
  await expect(page.getByRole('region',{name:'내 위치 도로 비교'})).toContainText('오래됐습니다')
  expect(terms).toEqual([])
  expect(requests()).toBe(0)
  expect(await calls()).toBe(1)
})

test('재난 안전·진료 중·개인 요청·부정문은 위치를 쓰지 않으며 내 위치 주변 검색은 조건 변경 시 재확인한다',async({page})=>{
  const {ask,calls,terms,requests}=await setup(page)
  for(const s of ['내 위치에서 지진 대피소 어디가 안전해?','내 위치 근처 진료 중인 병원','내 위치 근처 병원에 입원한 사람 찾아줘','내 위치 근처 대피소 검색하지 마']){
    await ask(s)
    await expect(button(page,'내 위치 확인')).toHaveCount(0)
    await expect(page.getByRole('region',{name:'공간분석 조건 확인'})).toHaveCount(0)
  }
  expect(await calls()).toBe(0)
  await ask('내 위치 근처 병원')
  await button(page,'내 위치 확인').click()
  await expect(button(page,'시설 조회 및 도로 비교')).toBeVisible()
  await page.getByLabel('시설 검색 반경').selectOption('500')
  await expect(button(page,'시설 조회 및 도로 비교')).toHaveCount(0)
  expect(terms).toEqual([])
  expect(requests()).toBe(0)
})

test('서울역 기준으로 확인 뒤 자동차 거리를 비교하고 지도 경로를 바꿀 수 있다',async({page})=>{
  await page.setViewportSize({width:390,height:844})
  const {ask,calls,requests,terms,last,leaks}=await setup(page,'station')
  const review=page.getByRole('region',{name:'공간분석 조건 확인'})
  await ask('서울역에서 차로 제일 가까운 커피숍이 어디야?')
  await expect(review).toContainText('시설별 도로거리 비교')
  await expect(review).toContainText('카페')
  await expect(review).toContainText('500 m')
  await expect(review).toContainText('브이월드')
  expect(terms).toEqual([])
  expect(requests()).toBe(0)
  await button(page,'분석 실행').click()
  const choices=last.locator('.road-choice')
  await expect(choices).toHaveCount(2)
  await expect(choices.first()).toContainText('나카페')
  await expect(choices.first()).toContainText('240 m')
  await expect(choices.last()).toContainText('430 m')
  await expect(last).toContainText('전체 최단 판단은 보류')
  await expect(last).toContainText('다카페')
  await expect(choices.first()).toHaveAttribute('aria-pressed','true')
  await choices.last().click()
  await expect(choices.last()).toHaveAttribute('aria-pressed','true')
  await expect(page.locator('.connection')).toContainText('3개 객체')
  expect(terms).toEqual(['카페'])
  expect(await calls()).toBe(0)
  expect(leaks).toEqual([])
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
})

test('이 중 차로 가장 가까운 곳은 직선 상위 5곳 밖에서도 고르고 재검색하지 않는다',async({page})=>{
  const {ask,calls,requests,terms,last}=await setup(page,'six')
  const review=page.getByRole('region',{name:'공간분석 조건 확인'})
  await ask('서울역 반경 1km 약국')
  await button(page,'분석 실행').click()
  await expect(last.locator('.near-place')).toHaveCount(5)
  await expect(last).not.toContainText('바약국')
  await last.getByRole('button',{name:'도로 거리순으로 비교해 줘'}).click()
  await expect(review).toContainText('6곳')
  await expect(review).toContainText('다시 조회하지 않습니다')
  await button(page,'취소').click()
  await ask('이 중 차로 가장 가까운 곳은?')
  await expect(review).toContainText('시설별 도로거리 비교')
  expect(requests()).toBe(0)
  await button(page,'분석 실행').click()
  await expect(last.locator('.road-choice')).toHaveCount(6)
  await expect(last.locator('.road-choice').first()).toContainText('바약국')
  await expect(last).toContainText('검색 후보 중 도로 최단')
  expect(terms).toEqual(['약국'])
  expect(requests()).toBe(1)
  await button(page,'새 대화').click()
  await ask('그중 자동차로 제일 가까운 곳은 어디야?')
  await expect(last).toContainText('주변 장소')
  await expect(review).toHaveCount(0)
  expect(await calls()).toBe(0)
  expect(terms).toEqual(['약국'])
})

test('도로 순위 질문은 출발지와 반경을 유지하고 임의 조건 완화나 위치 요청을 하지 않는다',async({page})=>{
  const {ask,calls,requests,terms}=await setup(page,'station')
  const review=page.getByRole('region',{name:'공간분석 조건 확인'})
  for(const [query,center,term,radius] of [
    ['서울역 반경 2km 주유소 도로거리 순으로 비교해줘','서울역','주유소','2 km'],
    ['강남역 주변 약국 중 자동차로 제일 가까운 곳','강남역','약국','500 m'],
    ['지금 여기서 차로 제일 가까운 편의점이 어디야','지도 중심','편의점','500 m'],
    ['여기서 차량으로 가장 가까운 주차장 알려쥐','지도 중심','주차장','500 m'],
    ['혹시 강남역 근방 약국 자동차로 제일 가까운 곳이 어디인지 알려줘','강남역','약국','500 m'],
    ['강남역에서 자동차로 제일 가까운 커피샵은 어디야?','강남역','카페','500 m'],
    ['거기에서 차로 제일 가까운 도서관은 어디인가요?','거기','도서관','500 m'],
    ['지금 지도 중심에서 카페 도로거리 비교','지도 중심','카페','500 m'],
    ['혹시 부산역 근처 1.5km 안에 병원 중 어디가 차로 제일 가까워요?','부산역','병원','1.5 km']
  ]){
    await ask(query)
    for(const text of ['시설별 도로거리 비교',center,term,radius])await expect(review,query).toContainText(text,{timeout:3000})
    await button(page,'취소').click()
  }
  for(const query of ['내 위치에서 차로 가장 가까운 주유소','서울역 주변 약국 도로거리 순으로 비교하지 마',
    '서울역에서 차로 가장 가까운 영업 중인 약국','서울역 반경 1 2km 카페 도로거리 비교',
    '서울역과 강남역에서 차로 제일 가까운 약국','서울역에서 차로 5분 안에 제일 가까운 주유소',
    '서울역 반경 6km 카페 도로 거리 비교','서울역 근처 카페와 약국 중 차로 제일 가까운 곳']){
    await ask(query)
    await expect(review,query).toHaveCount(0)
    if(query.startsWith('내 위치에서')){
      await expect(button(page,'내 위치 확인')).toBeVisible()
      await button(page,'취소').click()
    }else await expect(button(page,'내 위치 확인')).toHaveCount(0)
  }
  expect(await calls()).toBe(0)
  expect(terms).toEqual([])
  expect(requests()).toBe(0)
})

test('상한을 넘으면 일부만 도로거리로 정렬하지 않고 기존 순차 질문은 두 단계로 남긴다',async({page})=>{
  const {ask,last,terms,requests}=await setup(page,'many')
  const review=page.getByRole('region',{name:'공간분석 조건 확인'})
  await ask('서울역 반경 1km 카페 도로거리로 비교해 줘')
  await expect(review).toContainText('시설별 도로거리 비교')
  await button(page,'분석 실행').click()
  await expect(last).toContainText('반경을 줄여')
  await expect(last.locator('.road-choice')).toHaveCount(0)
  await ask('서울역 주변 약국 찾고 가장 가까운 곳까지 도로 최단거리 알려줘')
  await expect(review).toContainText('1단계')
  await button(page,'분석 실행').click()
  await expect(review).toContainText('2단계')
  expect(terms).toEqual(['카페','약국'])
  expect(requests()).toBe(0)
})

test('명시한 내 위치와 주유소도 두 번 확인하며 위치 확인만으로는 전송하지 않는다',async({page})=>{
  const {ask,terms,calls,last,requests,leaks}=await setup(page)
  const review=page.getByRole('region',{name:'내 위치 도로 비교'})
  await ask('제 위치에서 반경 1.5km 주유소 도로 거리순으로 알려줘')
  await expect(review).toContainText('주유소')
  await expect(review).not.toContainText('재난')
  await expect(page.getByLabel('시설 검색 반경')).toHaveValue('1500')
  expect(await calls()).toBe(0)
  await button(page,'내 위치 확인').click()
  await expect(review).toContainText('위치 확인 완료')
  expect(await calls()).toBe(1)
  expect(terms).toEqual([])
  expect(requests()).toBe(0)
  await button(page,'시설 조회 및 도로 비교').click()
  await expect(last.locator('.road-choice').first()).toContainText('나주유소')
  expect(terms).toEqual(['주유소'])
  expect(leaks).toEqual([])
  await ask('7번 경로 보여줘')
  await expect(page.getByRole('alert').filter({hasText:'경로 목록'})).toBeVisible()
  await expect(last.locator('.road-choice').first()).toHaveAttribute('aria-pressed','true')
  await ask('두 번째 경로 보여줘')
  await expect(last.locator('.road-choice').nth(1)).toHaveAttribute('aria-pressed','true')
  await ask('1번 경로로 바꿔줘')
  await expect(last.locator('.road-choice').first()).toHaveAttribute('aria-pressed','true')
  expect(await calls()).toBe(1)
  expect(terms).toEqual(['주유소'])
  expect(requests()).toBe(1)
})

test('복수 기준, 부정문, 도보, 연속된 숫자, 기기 반경 상한 초과는 위치 확인을 제안하지 않는다',async({page})=>{
  const {ask,terms,calls,requests}=await setup(page)
  await ask('서울역 가까운 병원 중 차로 가장 가까운 곳까지 몇 분이야?')
  await expect(page.locator('.conversation article').last()).toContainText('소요시간')
  for(const query of ['내 위치에서 4km 이내 주차장 도로거리 비교','내 위치 1 2km 약국 도로거리 비교',
    '내 위치 말고 부산역에서 차로 제일 가까운 주유소','내 위치에서 자동차로 제일 가까운 공원 찾지 마',
    '내 위치에서 약국 도로 거리로 비교하지 마','내 주변 약국과 주유소 도로 거리 비교',
    '우리집 근처 카페 도로 거리순으로 보여줘','제 위치에서 도보로 가장 가까운 약국 도로거리 비교',
    '현 위치에서 반경 1km 2km 카페 도로거리 비교','내 위치 50m 약국 도로거리 비교']){
    await ask(query)
    await expect(button(page,'내 위치 확인'),query).toHaveCount(0)
    await expect(button(page,'분석 실행'),query).toHaveCount(0)
  }
  expect(terms).toEqual([])
  expect(await calls()).toBe(0)
  expect(requests()).toBe(0)
})

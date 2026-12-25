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
    const items=['가','나','다'].map((name,i)=>({title:name+term,point:{x:127,y:37+(i+1)*.001}}))
    return {status:'OK',record:{total:'3'},page:{size:'1000',current:'1',total:'1'},result:{items}}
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

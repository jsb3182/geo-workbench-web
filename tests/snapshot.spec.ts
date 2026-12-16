import {test,expect} from '@playwright/test'
import {batchTime,readSnapshot} from '../src/api/snapshot'
test('수집 시각은 한국 시간과 연월일을 포함하고 잘못된 자료는 거부',async()=>{
  expect(batchTime(Date.parse('2026-12-13T15:05:00Z'))).toBe('2026-12-14 00:05')
  for(const payload of [null,{at:0},{at:Date.now()+86400000},{at:Date.now(),items:'목록'}]){
    await expect(readSnapshot('/traffic?zone=seoul',async()=>Response.json(payload))).rejects.toThrow()
  }
})
test('수집본을 다시 읽을 때 서버가 중단되어도 이전 자료를 시각과 함께 유지',async({page})=>{
  let reads=0
  await page.route('**/map-config',r=>r.fulfill({status:404}))
  await page.route('**/map-layers?*',r=>{
    reads++
    return reads===1?r.fulfill({json:{at:Date.parse('2026-12-12T15:00:00Z'),items:[{id:'s1',kind:'safe',x:127,y:38,name:'안개'}]}}):r.fulfill({status:503})
  })
  await page.goto('/#stats')
  const panel=page.locator('.stats-panel')
  await panel.getByLabel('주의운전',{exact:true}).check()
  await expect(panel).toContainText('2026-12-13 00:00')
  await panel.getByRole('button',{name:'수집본 다시 읽기'}).click()
  await expect(panel.getByRole('alert')).toContainText('이전 자료')
  await expect(panel.locator('[data-layer="safe"] output')).toHaveText('1')
  expect(reads).toBe(2)
})

const event='/map-layers?layer=event'
const tag='W/"event-1"'
const cachedResponse=()=>Response.json({at:123,items:[]},{headers:{etag:tag}})
const unchanged=(etag=tag)=>new Response(null,{status:304,headers:{etag}})
const condition=(init?:RequestInit)=>new Headers(init?.headers).get('if-none-match')

test('동일 조회를 하나로 합치고 조건부 재조회 결과와 다른 권역을 분리',async()=>{
  const seen:(string|null)[]=[]
  const http:typeof fetch=async(_,init)=>{
    seen.push(condition(init))
    return condition(init)?unchanged():cachedResponse()
  }
  const [a,b]=await Promise.all([readSnapshot(event,http),readSnapshot(event,http)])
  expect(seen).toEqual([null])
  a.at=999
  expect(b.at).toBe(123)
  await readSnapshot('/map-layers?layer=safe&tile=1',http)
  expect((await readSnapshot(event,http)).at).toBe(123)
  expect(seen).toEqual([null,null,tag])
})

test('검증에 실패한 응답이나 연결 장애를 이전 자료로 숨기지 않음',async()=>{
  const seen:(string|null)[]=[]
  const responses=[unchanged(),cachedResponse(),unchanged('W/"other"'),
    Response.json({at:0,items:[]},{headers:{etag:tag}}),cachedResponse(),
    new Response(null,{status:503}),Response.json({at:123,previous:true,items:[]})]
  const http:typeof fetch=async(_,init)=>{
    seen.push(condition(init))
    return responses.shift()!
  }
  await expect(readSnapshot(event,http)).rejects.toThrow()
  await readSnapshot(event,http)
  await expect(readSnapshot(event,http)).rejects.toThrow()
  await expect(readSnapshot(event,http)).rejects.toThrow()
  await readSnapshot(event,http)
  await expect(readSnapshot(event,http)).rejects.toThrow()
  expect((await readSnapshot(event,http)).previous).toBe(true)
  expect(seen).toEqual([null,null,tag,null,null,tag,null])
})

test('오래된 항목과 큰 수집본은 재사용하지 않고 임의 경로는 요청 전 차단',async()=>{
  const seen:(string|null)[]=[]
  const http:typeof fetch=async(path,init)=>{
    seen.push(condition(init))
    return path===event?Response.json({at:123,items:[],note:'X'.repeat(140000)},{headers:{etag:tag}}):cachedResponse()
  }
  for(const path of ['https://example.test/traffic?zone=seoul','/traffic?zone=seoul&key=test',event+'&lon=127','/search?q=private'])
    await expect(readSnapshot(path,http)).rejects.toThrow()
  expect(seen).toHaveLength(0)
  const tile='/map-layers?layer=safe&tile='
  for(let i=0;i<17;i++)await readSnapshot(tile+i,http)
  await readSnapshot(tile+'0',http)
  await readSnapshot(tile+'16',http)
  await readSnapshot(event,http)
  await readSnapshot(event,http)
  expect(seen.slice(-4)).toEqual([null,tag,null,null])
})

test('304를 받은 통계지도는 이전 자료 경고 없이 유지하고 변경된 수집본만 교체',async({page})=>{
  const seen:(string|undefined)[]=[]
  await page.route('**/map-config',r=>r.fulfill({status:404}))
  await page.route('**/map-layers?*',async r=>{
    seen.push(r.request().headers()['if-none-match'])
    if(seen.length===2)return r.fulfill({status:304,headers:{etag:tag}})
    if(seen.length===4)return r.fulfill({json:{at:123,items:[]}})
    const changed=seen.length>2
    await r.fulfill({headers:{etag:changed?'W/"event-2"':tag},json:{
      at:Date.parse('2026-12-12T15:00:00Z'),
      items:changed?[]:[{id:'s1',kind:'safe',x:127,y:38,name:'안개'}]
    }})
  })
  await page.goto('/#stats')
  const panel=page.locator('.stats-panel')
  await panel.getByLabel('주의운전',{exact:true}).check()
  const count=panel.locator('[data-layer="safe"] output')
  await expect(count).toHaveText('1')
  const refresh=panel.getByRole('button',{name:'수집본 다시 읽기'})
  await refresh.click()
  await expect.poll(()=>seen.length).toBe(2)
  await expect(refresh).toBeEnabled()
  await expect(panel.getByRole('alert')).toHaveCount(0)
  await expect(count).toHaveText('1')
  await refresh.click()
  await expect(count).toHaveText('0')
  await refresh.click()
  await expect(panel.getByRole('alert')).toContainText('이전 자료')
  await expect(panel).toContainText('2026-12-13 00:00')
  expect(seen).toEqual([undefined,tag,tag,'W/"event-2"'])
})

test('공개 교통 및 예측도 잘못된 식별자와 오래된 수집 응답을 받아들이지 않음',async()=>{
  const states:[string,string|null][]=[]
  const http:typeof fetch=async(path,init)=>{
    states.push([String(path),condition(init)])
    const forecast=String(path).startsWith('/map-layers?')
    const data=forecast?{date:'20261214',hour:'08',main:30,detour:null}:{count:0,items:[]}
    return Response.json({...data,at:condition(init)?122:123},{headers:{etag:tag}})
  }
  for(const path of ['/traffic?zone=seoul','/traffic?zone=jejuSouth','/map-layers?layer=forecast&section=101']){
    expect((await readSnapshot(path,http)).at).toBe(123)
    await expect(readSnapshot(path,http)).rejects.toThrow('수집 시각')
    expect(states.slice(-2)).toEqual([[path,null],[path,tag]])
  }
  for(const path of ['/traffic?zone=toString','/map-layers?layer=safe&tile=221'])
    await expect(readSnapshot(path,http)).rejects.toThrow('허용되지 않은')
  expect(states.length).toBe(6)
})

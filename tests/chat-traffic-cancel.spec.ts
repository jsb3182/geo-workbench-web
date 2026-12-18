import {expect,test} from '@playwright/test'
import {traffic} from '../src/api/traffic'

test('교통 조회 취소는 같은 수집본을 기다리는 다른 요청과 조건부 재조회를 유지한다',async()=>{
  const original=globalThis.fetch
  const headers:(string|null)[]=[]
  const tag='"seoul-1"'
  const data={at:Date.now(),area:'서울 도심',count:0,items:[]}
  let release!:()=>void
  const gate=new Promise<void>(done=>{release=done})
  globalThis.fetch=async(path,init)=>{
    expect(path).toBe('/traffic?zone=seoul')
    headers.push(new Headers(init?.headers).get('if-none-match'))
    await gate
    init?.signal?.throwIfAborted()
    return headers.length===1?Response.json(data,{headers:{etag:tag}}):new Response(null,{status:304,headers:{etag:tag}})
  }
  try{
    await expect(traffic('seoul',AbortSignal.abort())).rejects.toMatchObject({name:'AbortError'})
    expect(headers).toEqual([])
    const controller=new AbortController()
    const first=traffic('seoul',controller.signal)
    const second=traffic('seoul')
    controller.abort()
    await expect(first).rejects.toMatchObject({name:'AbortError'})
    expect(headers).toEqual([null])
    release()
    expect(await second).toEqual(data)
    expect(await traffic('seoul')).toEqual(data)
    expect(headers).toEqual([null,tag])
  }finally{
    release()
    globalThis.fetch=original
  }
})

test('모바일에서 느린 교통 분석을 즉시 취소하고 새 질문을 보내도 늦은 응답이 끼어들지 않는다',async({page})=>{
  await page.setViewportSize({width:360,height:720})
  let release!:()=>void
  const gate=new Promise<void>(done=>{release=done})
  await page.route('**/map-config',r=>r.fulfill({status:404}))
  await page.route('**/traffic?zone=seoul',async r=>{
    await gate
    await r.fulfill({json:{at:Date.now(),area:'서울 도심',count:1,items:[{road:'이전도로',speed:15,time:'10:00',link:'1'}]}})
  })
  await page.goto('./#chat')
  const input=page.getByLabel('공간분석 질문',{exact:true})
  const ask=async(q:string)=>{await input.fill(q);await input.press('Enter')}
  const messages=page.locator('.conversation article')
  const started=page.waitForRequest('**/traffic?zone=seoul')
  try{
    await ask('서울역 주변 교통상황')
    await started
    await page.getByRole('button',{name:'분석 취소',exact:true}).click()
    await expect(input).toBeEnabled({timeout:3000})
    await expect(messages).toHaveCount(0)
    await ask('서울역에서 용산역까지 직선거리')
    await expect(messages.last()).toContainText('2.82 km')
    const late=page.waitForResponse('**/traffic?zone=seoul')
    release()
    await (await late).finished()
    await ask('반대로 직선거리')
    await expect(messages.last()).toContainText('용산역 → 서울역')
    await expect(messages).toHaveCount(2)
    await expect(page.locator('.conversation')).not.toContainText('이전도로')
  }finally{release()}
})

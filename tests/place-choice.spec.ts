import {test,expect,type Page} from '@playwright/test'

const pick=(page:Page)=>page.getByRole('dialog',{name:'장소 선택'})
const button=(page:Page,name:string)=>page.getByRole('button',{name,exact:true})
const names=['서울특별시 가람구 가온로 11','부산광역시 누리구 새봄로 22']

// 지도 타일과 장소 응답을 모두 대체해 공용 키와 실제 위치를 쓰지 않는다.
async function fixture(page:Page,chat=true){
  const terms:string[]=[],zones:string[]=[],leaks:string[]=[]
  let deliver:()=>void
  const later=new Promise<void>(done=>{deliver=done})
  await page.route('**/map-config',r=>r.fulfill({json:{key:''}}))
  await page.route('**/traffic?zone=*',async r=>{
    zones.push(new URL(r.request().url()).search)
    await r.fulfill({json:{at:Date.now(),count:1,items:[{road:'봄길',speed:23,time:'2026-12-01 10:00',link:'1'}]}})
  })
  await page.exposeFunction('placeReply',async(name:string)=>{
    terms.push(name)
    if(name==='지연역')await later
    const items=names.map((road,i)=>({title:name,point:i?{x:129.076,y:35.18}:{x:126.98,y:37.565},address:{road,parcel:'가상동 '+(i+1)}}))
    if(name==='단일역')items.pop()
    return name==='없는역'?{status:'NOT_FOUND'}:{status:'OK',result:{items}}
  })
  await page.addInitScript(()=>{
    // 타 출처 스크립트를 만들지 않고 격리 프레임의 응답과 지연만 재현한다.
    const descriptor=Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype,'srcdoc')!
    Object.defineProperty(HTMLIFrameElement.prototype,'srcdoc',{...descriptor,set(html:string){
      const src=html.match(/src="([^"]+)"/)?.[1]
      if(!src||!src.includes('/req/'))return descriptor.set!.call(this,html)
      const url=new URL(src.replaceAll('&amp;','&'))
      if(url.pathname!=='/req/search')throw Error('장소 외의 조회 요청')
      const reply=(window as any).placeReply(url.searchParams.get('query'))
      this.onload=async()=>{
        const target=this.contentWindow
        const response=await reply
        if(this.isConnected)target?.postMessage({response},'*')
      }
      descriptor.set!.call(this,'<script>window.onmessage=e=>parent.postMessage(e.data,"*")<\/script>')
    }})
  })
  await page.route('https://*.vworld.kr/**',async r=>{ await r.fulfill({headers:{'Access-Control-Allow-Origin':'*'},contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')})
  })
  page.on('request',req=>{
    const u=new URL(req.url())
    if(u.port==='18762'||/가온로|새봄로|129\.076|126\.98[,& ]|직선거리/.test(decodeURI(u.search)+(req.postData()||'')))leaks.push(req.method())
  })
  await page.goto('./')
  await button(page,'하이브리드').click()
  await page.getByLabel('인증키',{exact:true}).fill(crypto.randomUUID())
  await button(page,'적용').click()
  if(chat)await page.getByRole('button',{name:/AI 브리핑/}).click()
  const q=page.getByLabel('공간분석 질문',{exact:true})
  const ask=async(s:string)=>{await q.fill(s);await q.press('Enter')}
  const dialog=pick(page)
  const confirm=dialog.getByRole('button',{name:'이 장소 사용'})
  const choose=async(i:number)=>{
    await dialog.getByRole('button',{name:new RegExp(names[i])}).click()
    await confirm.click()
  }
  const last=page.locator('.conversation article').last()
  return {q,terms,zones,leaks,ask,dialog,confirm,choose,last,release:()=>deliver()}
}

test('두 도시의 동명 장소는 출발지와 도착지별로 지도에서 확인하며 거리 재질문에는 재검색하지 않는다',async({page})=>{
  const {ask,terms,leaks,dialog,confirm,choose,last}=await fixture(page)
  await ask('중앙역에서 시청역까지 직선거리')
  await expect(dialog).toContainText('출발지')
  await expect(confirm).toBeDisabled()
  await expect(page.locator('.conversation article')).toHaveCount(0)
  await expect(dialog).toContainText(names[0])
  await expect(dialog).toContainText(names[1])
  await dialog.getByRole('button',{name:'지도 후보 1',exact:true}).click()
  await expect(dialog.getByRole('button',{name:/가온로/})).toHaveAttribute('aria-pressed','true')
  expect(terms).toEqual(['중앙역'])
  await confirm.click()
  await expect(dialog).toContainText('도착지')
  await expect(confirm).toBeDisabled()
  await choose(1)
  await expect(last).toContainText('직선거리 약')
  await expect(last).toContainText('가온로')
  await expect(last).toContainText('새봄로')
  await ask('반대로 직선으로는?')
  await expect(last).toContainText(/새봄로.*→.*가온로/)
  expect(terms).toEqual(['중앙역','시청역'])
  expect(leaks).toEqual([])
})

test('모바일에서 후보를 취소하면 원문과 직전 위치를 보존하고 교통 조회는 선택한 도심만 보낸다',async({page})=>{
  const {ask,q,dialog,choose,last,zones,leaks}=await fixture(page)
  await page.setViewportSize({width:320,height:660})
  await ask('서울역 좌표')
  await expect(last).toContainText('EPSG:5186')
  await ask('중앙역 주변 교통상황')
  await expect(dialog).toBeVisible()
  expect(await dialog.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2)
  await dialog.getByRole('button',{name:/새봄로/}).click()
  expect(zones).toEqual([])
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(q).toHaveValue('중앙역 주변 교통상황')
  await expect(q).toBeFocused()
  await ask('거기 좌표')
  await expect(last).toContainText('126.970700')
  await ask('중앙역 주변 교통상황')
  await choose(1)
  await expect(last).toContainText('새봄로')
  expect(zones).toEqual(['?zone=busan'])
  expect(leaks).toEqual([])
})

test('필지 기준점 취소는 검토창을 유지하고 평균 재질문은 확정한 장소를 재사용한다',async({page})=>{
  const {ask,terms,leaks,dialog,choose,last}=await fixture(page)
  await ask('중앙역 반경 500m에 걸치는 필지 수')
  await button(page,'예제 필지 사용').click()
  await button(page,'분석 실행').click()
  await expect(dialog).toContainText('필지')
  await dialog.getByRole('button',{name:'취소',exact:true}).click()
  await expect(button(page,'분석 실행')).toBeEnabled()
  await expect(page.locator('.conversation article')).toHaveCount(0)
  await button(page,'분석 실행').click()
  await choose(1)
  await expect(last).toContainText('새봄로')
  await ask('그럼 평균은요?')
  await expect(page.getByRole('region',{name:'필지 분석 확인'})).toContainText('새봄로')
  await button(page,'분석 실행').click()
  await expect(last).toContainText('평균은요')
  await expect(last).toContainText('새봄로')
  expect(terms).toEqual(['중앙역','중앙역'])
  expect(leaks).toEqual([])
})

test('지연 검색을 중단하고 새 질문을 하면 앞선 응답이 후보나 결과를 바꾸지 않는다',async({page})=>{
  const {ask,terms,leaks,dialog,last,release}=await fixture(page)
  await ask('지연역 좌표')
  await expect.poll(()=>terms.length).toBe(1)
  await button(page,'장소 검색 취소').click()
  await expect(page.locator('iframe[sandbox]')).toHaveCount(0)
  await ask('단일역 좌표')
  await expect(last).toContainText('126.980000')
  release()
  await ask('없는역 좌표')
  await expect(last).toContainText('장소를 찾지 못했습니다')
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('.conversation article')).toHaveCount(2)
  expect(terms).toEqual(['지연역','단일역','없는역'])
  expect(leaks).toEqual([])
})

test('단건 검색 후보를 취소하거나 입력을 바꾸면 임의로 지도에 확정하지 않는다',async({page})=>{
  const {dialog,terms,leaks,choose,release}=await fixture(page,false)
  await page.getByLabel('장소명').check()
  const field=page.getByRole('textbox',{name:'장소',exact:true})
  await field.fill('중앙역')
  await button(page,'장소 검색').click()
  await expect(dialog).toBeVisible()
  await expect(page.locator('.result h2')).toHaveCount(0)
  await dialog.getByRole('button',{name:'취소',exact:true}).click()
  await expect(field).toHaveValue('중앙역')
  await expect(page.locator('.result h2')).toHaveCount(0)
  await field.fill('지연역')
  await field.press('Enter')
  await expect.poll(()=>terms.length).toBe(2)
  await field.fill('시청역')
  await expect(page.locator('iframe[sandbox]')).toHaveCount(0)
  release()
  await field.press('Enter')
  await choose(1)
  await expect(page.locator('.result')).toContainText('새봄로')
  await expect(page.locator('.result')).toContainText('129.0760000')
  expect(leaks).toEqual([])
})

test('도착지 후보 확인을 취소하면 앞서 성공한 두 지점과 지도 결과를 유지한다',async({page})=>{
  const {ask,q,dialog,last,terms,choose}=await fixture(page)
  await ask('서울역에서 용산역까지 직선거리')
  await expect(last).toContainText('2.82 km')
  const query='중앙역에서 시청역까지 직선거리'
  await ask(query)
  await choose(0)
  await expect(dialog).toContainText('도착지')
  await dialog.getByRole('button',{name:'취소',exact:true}).click()
  await expect(q).toHaveValue(query)
  await expect(page.locator('.conversation article')).toHaveCount(1)
  await ask('반대로 직선으로는?')
  await expect(last).toContainText('용산역 → 서울역')
  expect(terms).toEqual(['중앙역','시청역'])
})

test('후보 지도만 열 수 없으면 목록의 주소와 좌표를 보고 반경을 확정한다',async({page})=>{
  const {ask,last,dialog,choose}=await fixture(page)
  await page.evaluate(()=>{
    const get=HTMLCanvasElement.prototype.getContext
    Object.defineProperty(HTMLCanvasElement.prototype,'getContext',{value:function(this:HTMLCanvasElement,...args:unknown[]){
      return this.closest('dialog')?null:Reflect.apply(get,this,args)
    }})
  })
  await ask('중앙역 반경 500m')
  await expect(dialog).toContainText('목록에서 주소와 좌표')
  await expect(dialog).toContainText('129.076000')
  await choose(1)
  await expect(last).toContainText('새봄로')
  await expect(last).toContainText('반경 500 m')
})

test('대화창을 닫으면 지연된 주소 응답의 프레임이 정리되고 다음 요청에 영향을 주지 않는다',async({page})=>{
  const {ask,q,terms,last,release}=await fixture(page)
  await ask('지연역 좌표')
  await expect.poll(()=>terms.length).toBe(1)
  await page.locator('aside').getByRole('button',{name:'닫기',exact:true}).click()
  await expect(page.locator('iframe[sandbox]')).toHaveCount(0)
  await page.getByRole('button',{name:/AI 브리핑/}).click()
  await expect(q).toHaveValue('지연역 좌표')
  release()
  await ask('서울역 좌표')
  await expect(last).toContainText('126.970700')
  await expect(page.locator('.conversation article')).toHaveCount(1)
})

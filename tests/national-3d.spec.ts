import {test,expect,type Page} from '@playwright/test'
import {createHash} from 'node:crypto'
import {gzipSync} from 'node:zlib'

const sha=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex')
const encode=(value:unknown)=>Buffer.from(JSON.stringify(value))
async function maps(page:Page,problem='' as ''|'terrain'|'terrainOnly'|'sea'|'buildings'|'empty'|'enhanced'){
  const paths:string[]=[],calls:string[]=[]
  const grid=Buffer.alloc(901*901*2)
  if(problem!=='sea')for(let i=0;i<901;i++)grid.writeInt16LE(50+Math.floor(i/5),i*901*2)
  const terrain=gzipSync(grid),overview=gzipSync(Buffer.alloc(850*800*2))
  const shape=[[127025250,37550100,127025470,37550100,127025470,37550200,127025250,37550200,127025250,37550100]]
  const buildings=gzipSync(encode(problem==='enhanced'?[[1,0,0,shape,1,12.5]]:[[1,0,2,shape]]))
  const digest=sha(terrain)
  const dem=encode({version:1,tiles:Object.fromEntries(Array.from({length:1088},(_,i)=>[(496+i%34)+'-'+(128+Math.floor(i/34)),digest]))})
  const enhanced=problem==='enhanced'?{version:2,release:'2026-12-16.0',heights:{record:1,floors:100,satellite:9500,assumed:399},footprints:{osm:101,eastAsia:9899,overture:0}}:{version:1}
  const osm=encode({...enhanced,count:10000,skipped:0,tiles:problem==='empty'?{'1271-375':sha(buildings)}:{'1270-375':sha(buildings)}})
  const data:Record<string,Buffer>={
    'index.json':encode({version:1,built:'2026-01-01',terrain:sha(dem),buildings:sha(osm),overview:sha(overview)}),
    'overview.bin':overview,'terrain/index.json':dem,'buildings/index.json':osm,
    'terrain/507-150.bin':terrain,
    'terrain/508-150.bin':problem==='terrain'?Buffer.from('손상'):terrain,
    'buildings/1270-375.bin':problem==='buildings'?Buffer.from('손상'):buildings
  }
  await page.route(/vworld\.kr|\/map-config/,route=>{calls.push('지도 호출');return route.abort()})
  await page.route('**/korea/**',route=>{
    const req=route.request(),key=req.url().split('/korea/')[1]
    paths.push(key)
    if(req.headers().referer||req.headers().cookie)calls.push('방문 정보')
    return data[key]?route.fulfill({body:data[key],contentType:key.endsWith('.bin')?'application/octet-stream':'application/json'}):route.abort()
  })
  return {paths,calls}
}
async function select(page:Page,simulation=true){
  const picker=page.locator('.national-select')
  await expect(picker.getByLabel('전국 지형도')).toBeVisible()
  await picker.getByLabel('경도',{exact:true}).fill('127.025')
  await picker.getByLabel('위도',{exact:true}).fill('37.55')
  await picker.getByRole('button',{name:simulation?'침수 실험':'3D 거리 보기',exact:true}).click()
}
test('챗봇은 지도 중심의 경사도 질문을 외부로 보내지 않고 동의한 뒤 지형을 연다',async({page})=>{
  const {calls,paths}=await maps(page,'terrainOnly')
  await page.goto('./#chat')
  const field=page.locator('#analysis-query')
  await field.fill('여기 경사도 보여줘')
  await field.press('Enter')
  const open=page.getByRole('button',{name:'지형 분석 열기'})
  await expect(open).toBeVisible()
  expect(paths).toEqual([])
  await open.click()
  const panel=page.getByRole('region',{name:'지형 분석'})
  await expect(panel.getByRole('button',{name:'경사도',exact:true})).toHaveAttribute('aria-pressed','true')
  await expect(panel.getByRole('img',{name:'지형단면 그래프'})).toBeVisible()
  expect(calls).toEqual([])
  expect(paths.filter(k=>k.startsWith('terrain/')&&k.endsWith('.bin')).length).toBe(2)
  expect(paths.some(k=>k.includes('buildings')||k.includes('?'))).toBe(false)
  await panel.getByRole('button',{name:'위치 다시 선택'}).click()
  await expect(page.getByLabel('전국 지형도')).toBeVisible()
})

test('지형도를 닫으면 지연된 타일이 다음 위치를 덮지 않는다',async({page})=>{
  await maps(page,'terrainOnly')
  let release!:()=>void
  const wait=new Promise<void>(ok=>release=ok)
  await page.route('**/terrain/508-150.bin',async route=>{
    await wait
    await route.fallback().catch(()=>{})
  },{times:1})
  await page.goto('./#terrain')
  const picker=page.locator('.national-select')
  await picker.getByLabel('경도',{exact:true}).fill('127.125')
  await picker.getByLabel('위도',{exact:true}).fill('37.625')
  const open=picker.getByRole('button',{name:'고도·경사·단면 분석'})
  const waiting=page.waitForRequest('**/terrain/508-150.bin')
  await open.click()
  await waiting
  await picker.getByRole('button',{name:'위치 다시 선택'}).click()
  await picker.getByLabel('위도',{exact:true}).fill('37.65')
  await open.click()
  const panel=page.getByRole('region',{name:'지형 분석'})
  await expect(panel).toContainText('122.0 m')
  release()
  await expect(panel).toContainText('37.650000')
  await expect(panel.getByRole('alert')).toHaveCount(0)
})

test('전국 지형 분석은 건물과 브이월드 없이 고도·경사·경로 단면을 잇고 다시 선택할 수 있다',async({page})=>{
  const {paths,calls}=await maps(page,'terrainOnly')
  await page.goto('./#terrain')
  const picker=page.locator('.national-select')
  await picker.getByLabel('경도',{exact:true}).fill('127.125')
  await picker.getByLabel('위도',{exact:true}).fill('37.625')
  await picker.getByRole('button',{name:'고도·경사·단면 분석'}).click()
  const panel=page.getByRole('region',{name:'지형 분석'})
  await expect(panel).toContainText('140.0 m')
  await expect(panel).toContainText('2026-01-01')
  await expect(panel).toContainText('누적 상승')
  await expect(panel.getByRole('img',{name:'지형단면 그래프'})).toBeVisible()
  await panel.getByRole('button',{name:'경사도',exact:true}).click()
  const atlas=panel.getByRole('application',{name:'상세 지형도'})
  await atlas.focus()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(panel).toContainText('37.624')
  await panel.getByRole('button',{name:'단면 그리기'}).click()
  const add=async(x:number,y:number)=>{
    const box=(await atlas.boundingBox())!
    await atlas.click({position:{x:box.width*x,y:box.height*y}})
  }
  await add(.5,.2)
  await expect(panel).toContainText('다음 지점')
  await add(.5,.8)
  await expect(panel).toContainText('3.60 km')
  await add(.8,.8)
  await expect(panel).toContainText('5.40 km')
  await panel.getByRole('button',{name:'마지막 지점 취소'}).click()
  await expect(panel).toContainText('3.60 km')
  const slider=panel.getByRole('slider',{name:'단면 위치'})
  await slider.press('Home')
  await expect(slider).toHaveValue('0')
  await slider.press('End')
  await expect(slider).toHaveValue('120')
  await panel.getByRole('button',{name:'기본 단면'}).click()
  await panel.getByLabel('분석 폭').selectOption('200')
  await expect(panel).toContainText('12.00 km')
  for(const width of [320,390,1360]){
    await page.setViewportSize({width,height:760})
    await expect(panel).toBeVisible()
    await expect(panel.getByText('45° 이상')).toBeVisible()
    expect(await panel.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1)
  }
  await panel.getByRole('button',{name:'위치 다시 선택'}).click()
  await expect(picker.getByLabel('경도',{exact:true})).toHaveValue('127.125')
  expect(paths.filter(k=>k.endsWith('.bin')&&k!=='overview.bin')).toEqual(['terrain/508-150.bin'])
  expect(paths.some(p=>p.includes('buildings')||p.includes('?'))).toBe(false)
  expect(calls).toEqual([])
})

test('전국 지형도는 범위 밖과 바다에서 잘못된 표고와 단면을 보여주지 않는다',async({page})=>{
  const {paths}=await maps(page,'sea')
  await page.goto('./#terrain')
  const picker=page.locator('.national-select')
  const lon=picker.getByLabel('경도',{exact:true}),lat=picker.getByLabel('위도',{exact:true})
  const open=picker.getByRole('button',{name:'고도·경사·단면 분석'})
  await lon.fill('132.5')
  await expect(open).toBeDisabled()
  await lon.fill('127.125')
  await lat.fill('40')
  await expect(open).toBeDisabled()
  expect(paths.some(k=>k.startsWith('terrain/'))).toBe(false)
  await lat.fill('37.625')
  await open.click()
  const panel=page.getByRole('region',{name:'지형 분석'})
  await expect(panel).toContainText('분석할 육지 자료가 없습니다')
  await expect(panel).toContainText('경로에 육지 표본이 없습니다')
  await expect(panel.getByRole('img',{name:'지형단면 그래프'})).toHaveCount(0)
  await expect(panel).not.toContainText('NaN')
})

test('상세 타일의 해시가 다르면 지형 분석을 멈추고 잘못된 높이를 표시하지 않는다',async({page})=>{
  await maps(page,'terrain')
  await page.goto('./#terrain')
  const picker=page.locator('.national-select')
  await picker.getByLabel('경도',{exact:true}).fill('127.125')
  await picker.getByLabel('위도',{exact:true}).fill('37.625')
  await picker.getByRole('button',{name:'고도·경사·단면 분석'}).click()
  const panel=page.getByRole('region',{name:'지형 분석'})
  await expect(panel.getByRole('alert')).toContainText('지형')
  await expect(panel.getByRole('slider')).toHaveCount(0)
  await panel.getByRole('button',{name:'위치 다시 선택'}).click()
  await expect(picker.getByLabel('전국 지형도')).toBeVisible()
})

test('전국 건물의 높이 근거와 외곽을 입체 보기와 침수 계산에서 공유한다',async({page})=>{
  const {calls}=await maps(page,'enhanced')
  await page.goto('./#terrain')
  await select(page,false)
  const modal=page.locator('.street-dialog')
  await expect(modal.locator('.source')).toContainText('건물 1개',{timeout:15000})
  const proof=modal.getByRole('button',{name:'높이 근거',exact:true})
  await proof.click()
  const legend=modal.getByRole('region',{name:'건물 높이 근거'})
  await expect(legend).toContainText('위성 추정 1개')
  await expect(legend).toContainText('명시 높이 0개')
  await expect(legend).toContainText('6m 가정 0개')
  await proof.click()
  await expect(legend).not.toBeVisible()
  await modal.getByRole('button',{name:'이곳 침수 실험'}).click()
  await expect(modal.getByTestId('wet')).toBeVisible({timeout:15000})
  await expect(modal).toContainText('위성 추정 1개')
  await expect(modal).toContainText('외곽만')
  expect(calls).toEqual([])
})
test('선택한 조회에만 공식 높이와 새 외곽을 반영하며 명칭은 저장하지 않는다',async({page,baseURL})=>{
  const origin='https://geo-workbench-33r.pages.dev'
  await page.context().route('**/*',async route=>{
    const url=new URL(route.request().url())
    if(url.origin!==origin)return route.abort()
    return route.fulfill({response:await page.request.get(new URL(url.pathname,baseURL!).href)})
  })
  const {calls}=await maps(page,'enhanced')
  await page.route('**/map-config',route=>route.fulfill({json:{key:crypto.randomUUID()}}))
  await page.addInitScript(()=>{
    const d=Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype,'srcdoc')!
    ;(window as any).wfsCount=0
    Object.defineProperty(HTMLIFrameElement.prototype,'srcdoc',{...d,set(html:string){
      if(!html.includes('api.vworld.kr/req/wfs?'))return d.set!.call(this,html)
      ;(window as any).wfsCount++
      const features=[0,.00052].map(d=>({type:'Feature',properties:{height:32,bld_nm:'노출금지예시'},
        geometry:{type:'Polygon',coordinates:[[[127.02525+d,37.5501],[127.02547+d,37.5501],
          [127.02547+d,37.5502],[127.02525+d,37.5502],[127.02525+d,37.5501]]]}}))
      const reply=JSON.stringify({type:'FeatureCollection',features})
      d.set!.call(this,html.split('<script src=')[0]+'<script>onResult('+reply+')</script>')
    }})
  })
  const callsMade=()=>page.evaluate(()=>(window as any).wfsCount)
  await page.goto(origin+'/#terrain')
  const box=page.getByLabel('국토부 건물로 보완')
  await expect(box).not.toBeChecked()
  expect(await callsMade()).toBe(0)
  await box.check()
  await select(page,false)
  const modal=page.locator('.street-dialog')
  await expect(modal.locator('.source')).toContainText('국토부 외곽 추가 1개 · 높이 보완 1개',{timeout:16000})
  await expect(modal.locator('.source')).toContainText('건물 2개')
  expect(await callsMade()).toBe(1)
  expect(calls).toEqual([])
  await modal.getByRole('button',{name:'이곳 침수 실험'}).click()
  await expect(modal.getByTestId('wet')).toBeVisible({timeout:15000})
  await expect(modal).toContainText('명시 높이 2개')
  await expect(modal).not.toContainText('노출금지예시')
  expect(await callsMade()).toBe(1)
})
test('국토부 건물 보완을 선택해도 연결이 안 되면 기존 공공자료를 유지한다',async({page})=>{
  await maps(page,'enhanced')
  await page.goto('./#rain')
  await page.getByLabel('국토부 건물로 보완').check({timeout:4000})
  await select(page)
  const modal=page.locator('.street-dialog')
  await expect(modal.getByTestId('wet')).toBeVisible({timeout:15000})
  await expect(modal).toContainText('국토부 조회 실패')
  await expect(modal).toContainText('건물 외곽 1개')
})
test('브이월드와 인증키 없이 전국 거리부터 같은 위치의 침수 실험까지 연다',async({page})=>{
  const {paths,calls}=await maps(page)
  await page.goto('./#terrain')
  const picker=page.locator('.national-select')
  await picker.getByLabel('시도 및 섬 선택').selectOption('경북 울릉 도동')
  await expect(picker.getByLabel('경도',{exact:true})).toHaveValue('130.9057')
  await picker.getByRole('button',{name:'선택 위치 확대'}).click()
  await expect(picker.getByRole('button',{name:'전국',exact:true})).toBeEnabled()
  await picker.getByLabel('경도',{exact:true}).fill('0')
  await expect(picker.getByRole('button',{name:'3D 거리 보기'})).toBeDisabled()
  await select(page,false)
  const modal=page.locator('dialog.street-dialog')
  await expect(modal.locator('.source')).toContainText('건물 1개',{timeout:15000})
  await expect(modal.getByText('브이월드 원본 3D')).toHaveCount(0)
  await modal.getByRole('button',{name:'건물 표시'}).click()
  await modal.getByRole('button',{name:'이곳 침수 실험'}).click()
  await expect(modal.getByTestId('wet')).toBeVisible({timeout:15000})
  await expect(modal).toContainText('Mapzen')
  await expect(modal).toContainText('건물 외곽 1개')
  expect(calls).toEqual([])
  expect(paths).toContain('terrain/508-150.bin')
  expect(paths).toContain('buildings/1270-375.bin')
  expect(paths.join()).not.toMatch(/\?|127\.025|37\.55/)
})
for(const problem of ['terrain','buildings','empty'] as const){
  test('독립 지형의 손상과 건물 미등록을 구분한다 · '+problem,async({page})=>{
    await page.setViewportSize({width:390,height:844})
    await maps(page,problem)
    await page.goto('./#rain')
    await select(page)
    const modal=page.locator('dialog.street-dialog')
    if(problem==='terrain'){
      await expect(modal.getByRole('alert')).toContainText('지형')
      await expect(modal.getByTestId('wet')).toHaveCount(0)
    }else{
      await expect(modal.getByTestId('wet')).toBeVisible({timeout:15000})
      await expect(modal).toContainText(problem==='buildings'?'건물 자료 확인 실패':'등록 건물 없음')
    }
  })
}
test('브이월드 인증키가 있어도 3D 엔진이 중단되면 침수 화면에서 독립 지형으로 복구한다',async({page,baseURL})=>{
  test.setTimeout(45000)
  const origin='https://geo-workbench-33r.pages.dev'
  await page.context().route('**/*',async route=>{
    const url=new URL(route.request().url())
    if(url.origin!==origin)return route.abort()
    if(url.pathname.startsWith('/roads/'))return route.abort()
    return route.fulfill({response:await page.request.get(new URL(url.pathname,baseURL!).href)})
  })
  const {paths}=await maps(page)
  await page.route('**/map-config',route=>route.fulfill({json:{key:crypto.randomUUID()}}))
  await page.goto(origin+'/#flood')
  await expect(page.getByLabel('전국 지형도')).toBeVisible({timeout:28000})
  await select(page)
  await expect(page.locator('dialog.street-dialog').getByTestId('wet')).toBeVisible({timeout:12000})
  expect(paths).toContain('terrain/508-150.bin')
  await expect(page.locator('iframe.vworld')).toHaveCount(0)
})
test('브이월드 3D 초기화가 끊기면 전국 지형을 선택할 수 있다',async({page})=>{
  test.skip(process.env.TEST_DEMO!=='1','정적 배포판')
  await page.route('**/map-config',route=>route.fulfill({json:{key:crypto.randomUUID()}}))
  await page.route(/vworld\.kr/,route=>route.abort())
  await page.goto('./')
  await page.getByRole('button',{name:'하이브리드',exact:true}).click()
  await page.getByLabel('인증키',{exact:true}).fill(crypto.randomUUID())
  await page.getByRole('button',{name:'적용',exact:true}).click()
  await page.getByRole('button',{name:'3D',exact:true}).click()
  await expect(page.getByRole('button',{name:'2D',exact:true})).toHaveAttribute('aria-pressed','true')
  await page.getByRole('button',{name:'전국 지형',exact:true}).click()
  await expect(page.getByLabel('전국 지형도')).toBeVisible({timeout:18000})
  await page.getByRole('button',{name:'지도 복귀'}).click()
  await expect(page.locator('dialog.street-dialog')).toHaveCount(0)
})

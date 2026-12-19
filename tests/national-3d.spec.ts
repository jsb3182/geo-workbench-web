import {test,expect,type Page} from '@playwright/test'
import {createHash} from 'node:crypto'
import {gzipSync} from 'node:zlib'

const sha=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex')
const encode=(value:unknown)=>Buffer.from(JSON.stringify(value))
async function maps(page:Page,problem='' as ''|'terrain'|'buildings'|'empty'|'enhanced'){
  const paths:string[]=[],calls:string[]=[]
  const grid=Buffer.alloc(901*901*2)
  for(let i=0;i<901;i++)grid.writeInt16LE(50+Math.floor(i/5),i*901*2)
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

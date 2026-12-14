import {expect,test,type Page} from '@playwright/test'
import {places,regionView} from '../src/sceneTime'
import {streetBox} from '../src/streetData'

test('전국 대표 도시와 섬의 바로가기는 서로 다른 거리 조회 범위를 만든다',()=>{
  const labels=['서울','부산','대구','인천','광주','대전','울산','세종','경기','강원','충북','충남','전북','전남','경북','경남','제주']
  const boxes=new Set<string>()
  for(const prefix of labels){
    const name=(Object.keys(places) as (keyof typeof places)[]).find(k=>k.startsWith(prefix)&&regionView(k,900,600).zoom>14)
    expect(name,prefix).toBeTruthy()
    boxes.add(streetBox(places[name!]))
  }
  expect(boxes.size).toBe(labels.length)
  expect(Object.keys(places).some(k=>k.includes('울릉'))).toBe(true)
})

async function streetFixture(page:Page,baseURL:string|undefined,start:string){
  test.setTimeout(55000)
  const base='https://geo-workbench-33r.pages.dev'
  const key=crypto.randomUUID()
  await page.context().route('**/*',async route=>{
    const url=new URL(route.request().url())
    if(url.origin!==base)return route.abort()
    if(url.pathname==='/map-config')return route.fulfill({json:{key}})
    if(url.pathname==='/vworld.html')return route.fulfill({contentType:'text/html',body:`<script>
      const nop=()=>{},Id=class{}
      window.vw={CoordZ:Id,Direction:Id,CameraPosition:Id,Map:class{
        setOption(){} setMapId(){} setInitPosition(){} setLogoVisible(){} setNavigationZoomVisible(){} getLayerElement(){}
        start(){vw.ws3dInitCallBack()}
      }}
      window.viewer={scene:{canvas:{clientHeight:600},terrainProvider:{},globe:{getHeight:nop},renderError:{addEventListener:nop},requestRender:nop},
        imageryLayers:{addImageryProvider:nop,remove:nop},camera:{getPickRay:nop,pickEllipsoid:()=>({}),moveEnd:{addEventListener:nop},frustum:{fovy:1},lookAt:nop,lookAtTransform:nop,cancelFlight:nop},
        clock:{},isDestroyed:()=>false,destroy:nop}
      window.Cesium={Math:{toRadians:x=>x,toDegrees:x=>x},Cartesian3:{fromDegrees:nop,clone:nop},Cartographic:{fromDegrees:nop,fromCartesian:()=>({longitude:129.16,latitude:35.16})},
        ScreenSpaceEventHandler:class{setInputAction(fn,id){if(id===1)window.selectPoint=fn}destroy(){}},ScreenSpaceEventType:{LEFT_CLICK:1},Matrix4:{},
        Color:{fromCssColorString:()=>({withAlpha:nop})},JulianDate:{clone:nop,fromDate:nop},
        UrlTemplateImageryProvider:Id,HeadingPitchRange:Id,EllipsoidTerrainProvider:Id,
        sampleTerrain:async(p,l,pts)=>pts.map((_,i)=>({height:parent.missing?undefined:10+Math.hypot(i%81-40,(i/81|0)-40)*.1}))}
    </script>`})
    if(url.pathname.startsWith('/roads/'))return route.abort()
    const res=await page.request.get(new URL(url.pathname,baseURL!).href)
    await route.fulfill({response:res})
  })
  await page.addInitScript(()=>{
    const requests:string[]=[]
    ;(window as any).requests=requests
    const d=Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype,'srcdoc')!
    Object.defineProperty(HTMLIFrameElement.prototype,'srcdoc',{...d,set(html:string){
      if(!html.includes('api.vworld.kr/req/'))return d.set!.call(this,html)
      const u=new URL(html.split('<script src="')[1].split('"')[0].replaceAll('&amp;','&'))
      const q=u.searchParams,box=q.get('geomFilter')
      requests.push(box||q.get('type')||'')
      const response:any={status:'OK'}
      const point={x:'126.55',y:'33.25'}
      if(box){
        const [x,z]=box.slice(4,-1).split(',').map(Number)
        const ring=[[x,z],[x+.0001,z],[x+.0001,z+.0001],[x,z+.0001],[x,z]]
        response.result={featureCollection:{features:[{geometry:{type:'Polygon',coordinates:[ring]},properties:{gro_flo_co:3}}]}}
      }else if(q.get('query')==='없는장소')response.status='NOT_FOUND'
      else if(q.get('query'))response.result={items:[{title:'서귀포 예시',point,address:{road:'가상길 5'}}]}
      else response.result={point}
      d.set!.call(this,html.split('<script src=')[0]+'<script>onResult('+JSON.stringify({response})+')</script>')
    }})
  })
  await page.goto(base+'/#'+start,{waitUntil:'domcontentloaded'})
}

test('거리에서 지역을 바꾸면 새 좌표로만 조회하고 검색 실패 시 이전 결과를 재사용하지 않는다',async({page,baseURL})=>{
  await streetFixture(page,baseURL,'street')
  const modal=page.getByRole('dialog',{name:'3D 거리 상세'})
  const btn=(name:string)=>modal.getByRole('button',{name,exact:true})
  const requests=()=>page.evaluate(()=>(window as any).requests as string[])
  await modal.getByLabel('지역 바로가기').selectOption({label:'부산 해운대'})
  expect(await requests()).toEqual([])
  await btn('브이월드 건물 불러오기').click()
  await expect(modal.locator('canvas')).toBeVisible()
  expect(await requests()).toEqual([streetBox(places['부산 해운대'])])
  await btn('다른 지역').click()
  await expect(modal.locator('canvas')).toHaveCount(0)
  await btn('주소·장소 검색').click()
  const field=modal.getByLabel('검색어',{exact:true})
  await field.fill('서귀포')
  await btn('검색').click()
  await modal.getByRole('button',{name:/서귀포 예시/}).click()
  await btn('브이월드 건물 불러오기').click()
  await expect(modal.locator('canvas')).toBeVisible()
  expect((await requests()).at(-1)).toBe(streetBox([126.55,33.25]))
  await btn('다른 지역').click()
  await btn('주소·장소 검색').click()
  await field.fill('없는장소')
  await btn('검색').click()
  await expect(modal.getByRole('alert')).toBeVisible()
  await expect(btn('브이월드 건물 불러오기')).toBeDisabled()
  for(const type of ['ROAD','PARCEL']){
    await modal.getByLabel('검색 유형').selectOption(type)
    await field.fill('예시 123')
    await btn('검색').click()
    await expect(btn('브이월드 건물 불러오기')).toBeEnabled()
    expect((await requests()).at(-1)).toBe(type)
  }
  await field.fill('입력 변경')
  await expect(btn('브이월드 건물 불러오기')).toBeDisabled()
  await page.setViewportSize({width:360,height:720})
  expect(await modal.locator('.prompt').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2)
})

test('지형 침수의 강우·감수 재생과 지역 전환, 지형 누락 시 결과 차단',async({page,baseURL})=>{
  await page.emulateMedia({reducedMotion:'reduce'})
  await streetFixture(page,baseURL,'flood')
  const modal=page.getByRole('dialog',{name:'3D 거리 상세'})
  const button=(name:string)=>modal.getByRole('button',{name,exact:true})
  await modal.getByLabel('지역 바로가기').selectOption({label:'울산 도심'})
  await button('침수 시뮬레이션 시작').click({timeout:7000})
  const flood=modal.getByRole('region',{name:'지형 침수 시뮬레이션'})
  await expect(flood.locator('canvas')).toBeVisible()
  const slider=flood.getByLabel('침수 경과 시간')
  await expect(slider).toBeEnabled({timeout:12000})
  await slider.fill('0')
  await expect(flood.getByTestId('wet')).toHaveText('0 m²')
  await slider.fill('30')
  await expect(flood.getByTestId('wet')).not.toHaveText('0 m²')
  await button('침수 재생').click()
  await expect.poll(async()=>Number(await slider.inputValue())).toBeGreaterThan(30)
  await button('침수 일시정지').click()
  await flood.getByLabel('강우 강도').selectOption('0')
  await button('다시 계산').click()
  await expect(slider).toBeEnabled()
  await slider.fill('45')
  await expect(flood.getByTestId('wet')).toHaveText('0 m²')
  await page.setViewportSize({width:375,height:760})
  expect(await flood.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThan(2)
  await button('다른 지역').click()
  await button('지도 복귀').click()
  await page.getByRole('button',{name:'침수',exact:true}).click()
  await page.getByRole('button',{name:'지도에서 선택',exact:true}).click({timeout:4000})
  await page.frameLocator('iframe.vworld').locator('body').evaluate(()=>{(window as any).selectPoint({position:{}})})
  await expect(button('침수 시뮬레이션 시작')).toBeVisible()
  await page.evaluate(()=>{(window as any).missing=true})
  await button('침수 시뮬레이션 시작').click()
  await expect(modal.getByRole('alert')).toContainText('지형')
  const box=await page.evaluate(()=>(window as any).requests.at(-1))
  const [west,south,east,north]=box.slice(4,-1).split(',').map(Number)
  expect((west+east)/2).toBeCloseTo(129.16,4)
  expect((south+north)/2).toBeCloseTo(35.16,4)
  await expect(modal.locator('canvas')).toHaveCount(0)
})

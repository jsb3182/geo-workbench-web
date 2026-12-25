import {expect,test,type Page} from '@playwright/test'
import {createHash} from 'node:crypto'
import {localAssetUrl} from './localAssetUrl'
import {gzipSync} from 'node:zlib'
import {places,regionView} from '../src/features/scene/sceneTime'
import {streetBox} from '../src/features/street/streetData'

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

// 다음 시험과 이전 페이지의 응답이 섞이지 않도록 모든 화면 검증 후에만 문서를 닫는다.
// 새 요청이 멈춘 뒤 이미 시작한 응답을 기다리며 라우트 오류를 무시하지 않는다.
async function finishRoutes(page:Page){
  await page.goto('about:blank')
  await page.unrouteAll({behavior:'wait'})
  await page.context().unrouteAll({behavior:'wait'})
}
test.afterEach(async({page})=>{
  if(!page.isClosed()&&page.url().startsWith('https://geo-workbench-33r.pages.dev/'))await finishRoutes(page)
})

async function streetFixture(page:Page,baseURL:string|undefined,start:string){
  test.setTimeout(65000)
  // 배경 타일과 선택 검사는 정지된 화면에서 실행한다. 보행 애니메이션은 별도 시험한다.
  await page.emulateMedia({reducedMotion:'reduce'})
  if(start==='street')await page.setViewportSize({width:880,height:560})
  const base='https://geo-workbench-33r.pages.dev'
  const key=crypto.randomUUID()
  let forwarding=0
  await page.context().route('**/*',async route=>{
    const url=new URL(route.request().url())
    if(url.origin!==base)return route.abort()
    if(url.pathname==='/map-config')return route.fulfill({json:{key}})
    if(url.pathname==='/vworld.html')return route.fulfill({contentType:'text/html',body:`<script>
      const nop=()=>{},Id=class{}
      window.pins=new Set()
      window.vw={CoordZ:Id,Direction:Id,CameraPosition:Id,Map:class{
        setOption(){} setMapId(){} setInitPosition(){} setLogoVisible(){} setNavigationZoomVisible(){} getLayerElement(){}
        start(){vw.ws3dInitCallBack()}
      }}
      window.viewer={scene:{canvas:{clientHeight:600},terrainProvider:{},globe:{getHeight:nop,tileLoadProgressEvent:{addEventListener:f=>{window.changed=f}}},renderError:{addEventListener:nop},requestRender:nop},
        imageryLayers:{addImageryProvider:nop,remove:nop},camera:{getPickRay:nop,pickEllipsoid:()=>({}),moveStart:{addEventListener:f=>window.moving=f},moveEnd:{addEventListener:f=>window.stopped=f},frustum:{fovy:1},lookAt:p=>parent.focusPoint=p,lookAtTransform:nop,cancelFlight:nop},
        entities:{add:p=>{pins.add(p);return p},remove:p=>pins.delete(p)},
        dataSources:{add:nop,remove:nop},clock:{},isDestroyed:()=>false,destroy:nop}
      window.Cesium={Math:{toRadians:x=>x,toDegrees:x=>x},Cartesian3:{fromDegrees:(x,y)=>[x,y],clone:nop},Cartographic:{fromDegrees:nop,fromCartesian:()=>({longitude:129.16,latitude:35.16})},
        ScreenSpaceEventHandler:class{setInputAction(fn,id){if(id===1)window.selectPoint=fn}destroy(){}},ScreenSpaceEventType:{LEFT_CLICK:1},Matrix4:{},
        HeightReference:{CLAMP_TO_GROUND:1},GeoJsonDataSource:{load:async()=>({})},
        Color:{ROYALBLUE:{withAlpha:nop},TEAL:'teal',WHITE:'white',fromCssColorString:()=>({withAlpha:nop})},JulianDate:{clone:nop,fromDate:nop},
        UrlTemplateImageryProvider:Id,HeadingPitchRange:Id,EllipsoidTerrainProvider:Id,
        sampleTerrain:async(p,l,pts)=>pts.map((_,i)=>({height:parent.missing?undefined:10+Math.hypot(i%81-40,(i/81|0)-40)*.1}))}
    </script>`})
    if(url.pathname.startsWith('/roads/'))return route.abort()
    forwarding++
    try{
      const res=await page.request.get(localAssetUrl(url,baseURL!))
      await route.fulfill({response:res})
    }finally{forwarding--}
  })
  await page.addInitScript(()=>{
    const requests:string[]=[]
    ;(window as any).requests=requests
    ;(window as any).layers=[]
    const d=Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype,'srcdoc')!
    Object.defineProperty(HTMLIFrameElement.prototype,'srcdoc',{...d,set(html:string){
      if(!html.includes('api.vworld.kr/req/'))return d.set!.call(this,html)
      const u=new URL(html.split('<script src="')[1].split('"')[0].replaceAll('&amp;','&'))
      const q=u.searchParams
      const wfs=u.pathname==='/req/wfs'
      const [south,west,north,east]=(q.get('bbox')||'').split(',')
      const box=wfs?'BOX('+[west,south,east,north].join(',')+')':q.get('geomFilter')
      if(wfs){
        const ok=q.get('service')==='WFS'&&q.get('version')==='1.1.0'&&q.get('typename')==='lt_c_bldginfo'&&
          q.get('format_options')==='callback:onResult'&&q.get('output')==='text/javascript'&&q.get('srsname')==='EPSG:4326'
        if(!ok)throw Error('브이월드 WFS 요청 형식 확인')
      }
      requests.push(box||q.get('type')||'')
      const response:any={status:'OK'}
      const point={x:'126.55',y:'33.25'}
      if(box)(window as any).layers.push(wfs?'WFS':q.get('data'))
      if(q.get('data')==='LT_C_DESCH'){
        response.result={featureCollection:{features:[{geometry:{type:'Polygon',coordinates:[]},properties:{hakgudo_nm:'예시학구',edu_nm:'교육지원청'}}]}}
      }else if(box){
        const [w,s,e,n]=box.slice(4,-1).split(',').map(Number)
        const x=(w+e)/2+.00007,z=(s+n)/2,a=.00015
        const ring=[[x-a,z-a],[x+a,z-a],[x+a,z+a],[x-a,z+a],[x-a,z-a]]
        response.result={featureCollection:{features:[{geometry:{type:'Polygon',coordinates:[ring]},properties:wfs||q.get('data')==='LT_C_BLDGINFO'?{grnd_flr:3,height:12.6,bld_nm:'건물 예시',archarea:123.46,totalarea:313.46,useapr_day:'20120604',ufid:'미출력'}:{gro_flo_co:3,rd_nm:'가상길',buld_nm:'건물 예시'}}]}}
      }else if(q.get('query')==='없는장소')response.status='NOT_FOUND'
      else if(q.get('query'))response.result={items:[{title:'서귀포 예시',point,address:{road:'가상길 5'}}]}
      else if(q.get('request')==='getaddress')response.result=[{type:'ROAD',text:'가상길 5'}]
      else response.result={point}
      // 서귀포처럼 기본 캐시 한도를 넘는 밀집 지역을 합성 자료로 재현한다.
      const count=(window as any).dense as number
      if(wfs&&count){
        const [w,s,e,n]=box!.slice(4,-1).split(',').map(Number)
        const dx=(e-w)/34,dz=(n-s)/31
        response.result.featureCollection.features=Array.from({length:count},(_,i)=>{
          const x=w+dx*(i%34+.1),z=s+dz*(Math.floor(i/34)+.1),r=dx*.6,h=dz*.6
          return {type:'Feature',properties:{grnd_flr:2,height:7},geometry:{type:'Polygon',
            coordinates:[[[x,z],[x+r,z],[x+r,z+h],[x,z+h],[x,z]]]}}
        })
      }
      if(box&&(window as any).emptyArea)response.result.featureCollection.features=[]
      const result=wfs?((window as any).wfsError?null:{
        type:'FeatureCollection',features:response.result.featureCollection.features,totalFeatures:(window as any).cutoff?1000:((window as any).emptyArea?0:count||1)
      }):{response}
      d.set!.call(this,html.split('<script src=')[0]+'<script>onResult('+JSON.stringify(result)+')</script>')
    }})
  })
  await page.goto(base+'/#'+start,{waitUntil:'domcontentloaded'})
  // 3D 복귀 시 공개 색인 요청이 이어질 수 있다. 미완료 라우트를 남기고 시험을 끝내지 않는다.
  return ()=>expect.poll(()=>forwarding,{message:'로컬 자료 응답 완료'}).toBe(0)
}

test('3D는 위치 권한 없이 내 위치 한 점만 복원하고 지울 때 지도 선택은 유지한다',async({page,baseURL})=>{
  const here=[127.125,36.375]
  await page.context().setGeolocation({longitude:here[0],latitude:here[1],accuracy:15})
  await page.context().grantPermissions(['geolocation'],{origin:'https://geo-workbench-33r.pages.dev'})
  await streetFixture(page,baseURL,'3d')
  const frame=page.locator('iframe.vworld')
  const body=page.frameLocator('iframe.vworld').locator('body')
  const button=(name:string)=>page.getByRole('button',{name,exact:true})
  const points=()=>body.evaluate(()=>Array.from((window as any).pins,(v:any)=>v.position))
  await expect(frame).toHaveAttribute('allow',"geolocation 'none'")
  await expect(page.locator('.map')).toHaveAttribute('data-ready','true')
  expect(await points()).toEqual([])
  await button('내 위치 조회').click()
  await expect.poll(points).toEqual([here])
  await button('2D').click()
  await expect(frame).toHaveCount(0)
  await button('3D').click()
  // 새 엔진이 뜨기 전에 받은 좌표가 준비 직후 한 번만 표시돼야 한다.
  await expect.poll(points).toEqual([here])
  expect(await page.evaluate(()=>(window as any).requests)).toEqual([])
  await body.evaluate(()=>{(window as any).selectPoint({position:{}})})
  await expect.poll(points).toEqual([here,[129.16,35.16]])
  await button('내 위치 지우기').click()
  await expect.poll(points).toEqual([[129.16,35.16]])
})

test('거리에서 지역을 바꾸면 새 좌표로만 조회하고 검색 실패 시 이전 결과를 재사용하지 않는다',async({page,baseURL})=>{
  await streetFixture(page,baseURL,'street')
  const modal=page.getByRole('dialog',{name:'3D 거리 상세'})
  const btn=(name:string)=>modal.getByRole('button',{name,exact:true})
  const requests=()=>page.evaluate(()=>(window as any).requests as string[])
  await modal.getByLabel('지역 바로가기').selectOption({label:'부산 해운대'})
  await expect(modal.locator('.source')).toContainText('통합건물 WFS')
  await expect(modal.locator('canvas')).toBeVisible()
  expect(await requests()).toEqual([streetBox(places['부산 해운대'])])
  await btn('다른 지역').click()
  await expect(modal.locator('canvas')).toHaveCount(0)
  await btn('주소·장소 검색').click()
  const field=modal.getByLabel('검색어',{exact:true})
  await field.fill('서귀포')
  await btn('검색').click()
  await modal.getByRole('button',{name:/서귀포 예시/}).click()
  await expect(modal.locator('canvas')).toBeVisible()
  expect((await requests()).at(-1)).toBe(streetBox([126.55,33.25]))
  await btn('다른 지역').click()
  await btn('주소·장소 검색').click()
  await field.fill('없는장소')
  await btn('검색').click()
  await expect(modal.getByRole('alert')).toBeVisible()
  await expect(btn('브이월드 건물 불러오기')).toBeDisabled()
  await modal.getByLabel('선택하면 자동으로 열기').uncheck()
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

test('주소 검색과 지도 직접 지정에서 자동 조회하고 수동 모드는 선택만 한다',async({page,baseURL})=>{
  await streetFixture(page,baseURL,'street')
  const modal=page.getByRole('dialog',{name:'3D 거리 상세'})
  const btn=(name:string)=>modal.getByRole('button',{name,exact:true})
  await btn('주소·장소 검색').click()
  await modal.getByLabel('검색 유형').selectOption('ROAD')
  await modal.getByLabel('검색어',{exact:true}).fill('시험로 1')
  await btn('검색').click()
  await expect(modal.locator('.source')).toContainText('통합건물 WFS')
  await btn('다른 지역').click()
  await btn('지도에서 지점 선택').click()
  await expect(modal).toHaveCount(0)
  await page.frameLocator('iframe.vworld').locator('body').evaluate(()=>{(window as any).selectPoint({position:{}})})
  await expect(modal.locator('.source')).toContainText('통합건물 WFS')
  expect(await page.evaluate(()=>(window as any).requests.at(-1))).toBe(streetBox([129.16,35.16]))
  await btn('다른 지역').click()
  await modal.getByLabel('선택하면 자동으로 열기').uncheck()
  await modal.getByLabel('지역 바로가기').selectOption({label:'대구 동성로'})
  await expect(btn('브이월드 건물 불러오기')).toBeEnabled()
  await modal.getByLabel('건물 자료').selectOption('address')
  await btn('지도에서 지점 선택').click()
  await page.frameLocator('iframe.vworld').locator('body').evaluate(()=>{(window as any).selectPoint({position:{}})})
  await expect(modal.getByLabel('선택하면 자동으로 열기')).not.toBeChecked()
  await expect(modal.getByLabel('건물 자료')).toHaveValue('address')
  expect(await page.evaluate(()=>(window as any).layers)).toEqual(['WFS','WFS'])
})

test('밀집한 통합건물 883동을 한 화면에 그리고 1,000건 응답은 완전한 거리로 표시하지 않는다',async({page,baseURL})=>{
  await streetFixture(page,baseURL,'street')
  const modal=page.getByRole('dialog',{name:'3D 거리 상세'})
  await page.evaluate(()=>{(window as any).dense=883})
  await modal.getByLabel('지역 바로가기').selectOption({label:'제주 서귀포'})
  await expect(modal.locator('.source')).toContainText('브이월드 건물 883개',{timeout:12000})
  await expect(modal.locator('canvas')).toBeVisible()
  await modal.getByRole('button',{name:'다른 지역'}).click()
  await page.evaluate(()=>{(window as any).dense=1000})
  await modal.getByLabel('지역 바로가기').selectOption({label:'제주 서귀포'})
  await expect(modal.getByRole('alert')).toContainText('한도')
  await expect(modal.locator('canvas')).toHaveCount(0)
})

test('WFS 실패는 통합자료로 복구하고 잘린 조회는 빈틈이 있는 장면으로 표시하지 않는다',async({page,baseURL})=>{
  await streetFixture(page,baseURL,'street')
  const modal=page.getByRole('dialog',{name:'3D 거리 상세'})
  await page.evaluate(()=>{(window as any).wfsError=true})
  await modal.getByLabel('지역 바로가기').selectOption({label:'서울 시청'})
  await expect(modal.locator('.source')).toContainText('통합건물정보')
  await expect(modal).toContainText('건물 총건수 미제공')
  expect(await page.evaluate(()=>(window as any).layers)).toEqual(['WFS','LT_C_BLDGINFO'])
  await modal.getByRole('button',{name:'다른 지역'}).click()
  await page.evaluate(()=>{(window as any).wfsError=false;(window as any).cutoff=true})
  await modal.getByLabel('지역 바로가기').selectOption({label:'서울 시청'})
  await expect(modal.getByRole('alert')).toContainText('한도')
  await expect(modal.locator('canvas')).toHaveCount(0)
  expect(await page.evaluate(()=>(window as any).layers)).toEqual(['WFS','LT_C_BLDGINFO','WFS'])
})

test('지형 침수의 강우·감수 재생과 지역 전환, 지형 누락 시 결과 차단',async({page,baseURL})=>{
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

test('거리 실제 지형과 위성·기본지도 전환, 건물 표시, 원본 3D 복귀와 영상 실패를 확인한다',async({page,baseURL})=>{
  const drained=await streetFixture(page,baseURL,'street')
  const modal=page.getByRole('dialog',{name:'3D 거리 상세'})
  const btn=(name:string)=>modal.getByRole('button',{name,exact:true})
  await modal.getByLabel('건물 자료').selectOption('address')
  const calls:string[]=[]
  const tile=await page.evaluate(()=>{
    const canvas=document.createElement('canvas')
    canvas.width=canvas.height=256
    const ctx=canvas.getContext('2d')!
    ctx.fillStyle='#648165';ctx.fillRect(0,0,256,256)
    return canvas.toDataURL('image/png').split(',')[1]
  })
  await page.route('https://api.vworld.kr/req/wmts/**',route=>{
    const url=new URL(route.request().url())
    if(!url.pathname.includes('/Satellite/'))return route.abort()
    calls.push(url.hostname)
    return route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},contentType:'image/png',
      body:Buffer.from(tile,'base64')})
  })
  await btn('브이월드 건물 불러오기').click()
  await expect(modal.locator('canvas')).toBeVisible()
  await expect(modal.locator('.source')).toContainText('지형 L14')
  // 화면 표시와 영상 준비 시점을 구분하고, 캐시로 돌아올 때도 실제 선택 상태를 확인한다.
  const expectSatellite=async()=>{
    await expect(modal.locator('.notice-text').filter({hasText:'불러오는 중'})).toHaveCount(0,{timeout:14000})
    await expect(modal.locator('.notice-text')).toHaveCount(0)
    await expect(btn('위성영상')).toHaveAttribute('aria-pressed','true')
  }
  await expect.poll(()=>calls.length,{timeout:10000}).toBeGreaterThan(0)
  await expectSatellite()
  await modal.locator('canvas').click({position:{x:440,y:280}})
  await expect(modal.locator('.info')).toContainText('가상길')
  await expect(modal.locator('.info')).toContainText('지상 3층')
  await btn('건물 표시').click()
  await expect(btn('건물 표시')).toHaveAttribute('aria-pressed','false')
  await expect(modal.locator('.info')).toHaveCount(0)
  await btn('기본지도').click()
  await expect(modal.getByRole('status')).toContainText('실패 · 지형 표시',{timeout:14000})
  await expect(btn('지형')).toHaveAttribute('aria-pressed','true')
  const before=calls.length
  await btn('위성영상').click()
  await expectSatellite()
  expect(calls).toHaveLength(before)
  await page.setViewportSize({width:360,height:740})
  expect(await modal.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true)
  await btn('다른 지역').click()
  await page.evaluate(()=>{(window as any).missing=true})
  await btn('브이월드 건물 불러오기').click()
  await expect(modal.locator('.source')).toContainText('평면 표시')
  await btn('브이월드 원본 3D').click()
  await expect(modal).toHaveCount(0)
  await expect(page.locator('.map')).toHaveAttribute('data-view','브이월드 3D')
  await expect(page.locator('.map')).toHaveAttribute('data-ready','true')
  await drained()
  await finishRoutes(page)
  await drained()
})

test('원본 3D로 돌아가면 구역 중심 대신 선택한 건물 중심으로 이동한다',async({page,baseURL})=>{
  await streetFixture(page,baseURL,'street')
  const modal=page.getByRole('dialog',{name:'3D 거리 상세'})
  await modal.getByLabel('지역 바로가기').selectOption({label:'부산 해운대'})
  await modal.locator('canvas').click({position:{x:440,y:280}})
  await expect(modal.locator('.info')).toContainText('건물 예시')
  await modal.getByRole('button',{name:'브이월드 원본 3D'}).click()
  await expect(modal).toHaveCount(0)
  const [x,y]=await page.evaluate(()=>(window as any).focusPoint)
  expect(x).toBeCloseTo(places['부산 해운대'][0]+.00007,5)
  expect(y).toBeCloseTo(places['부산 해운대'][1],5)
})

test('브이월드 비교는 구역을 다시 요청하지 않고 요약에 검색 위치나 원본을 담지 않는다',async({page,baseURL})=>{
  await streetFixture(page,baseURL,'flood')
  const modal=page.getByRole('dialog',{name:'3D 거리 상세'})
  const click=(name:string)=>modal.getByRole('button',{name,exact:true}).click()
  await click('침수 시뮬레이션 시작')
  const slider=modal.getByLabel('침수 경과 시간')
  await expect(slider).toBeEnabled({timeout:15000})
  await click('비교 조건 추가')
  await click('두 조건 계산')
  await expect(slider).toBeEnabled({timeout:15000})
  await click('비교 B 지도')
  await click('침수 증감 지도')
  await expect(modal.getByRole('group',{name:'같은 시각의 침수 증감 면적'})).toBeVisible()
  expect(await page.evaluate(()=>(window as any).requests.length)).toBe(1)
  await click('결과 저장')
  await expect(modal.getByRole('button',{name:'현재 격자 GeoPackage'})).toHaveCount(0)
  const download=page.waitForEvent('download')
  await click('전체 시간 CSV')
  const file=await download
  const {readFile}=await import('node:fs/promises')
  const text=await readFile(await file.path(),'utf8')
  expect(text).toContain('국토교통부 브이월드')
  expect(text).toContain('B만 침수 (m²)')
  await click('시간 지도')
  await click('누적 침수 시간')
  await click('시간 지도 조건 B')
  await click('결과 저장')
  await expect(modal.getByRole('button',{name:'현재 격자 GeoPackage'})).toHaveCount(0)
  const timing=page.waitForEvent('download')
  await click('시간 구간 CSV')
  const areas=await readFile(await (await timing).path(),'utf8')
  expect(areas).toContain('누적 침수 시간')
  await click('평면')
  const ground=modal.locator('.world canvas')
  await ground.click()
  await expect(modal.locator('.probe')).toContainText('건물 영역')
  await expect(modal.getByRole('button',{name:'수심 그래프'})).toHaveCount(0)
  const rect=await ground.boundingBox()
  await ground.click({position:{x:rect!.width/2+rect!.height*.2,y:rect!.height/2}})
  await expect(modal.getByRole('button',{name:'수심 그래프'})).toBeVisible()
  await click('수심 그래프')
  const chart=modal.getByRole('region',{name:'선택 지점 수심 그래프'})
  await chart.getByLabel('그래프 시각').fill('15')
  await expect(slider).toHaveValue('15')
  await expect(chart.getByRole('button',{name:'비교 B 지도'})).toHaveAttribute('aria-pressed','true')
  await click('지점 비교')
  const area=(await ground.boundingBox())!
  await ground.click({position:{x:area.width/2-area.height*.2,y:area.height/2}})
  await expect(modal.locator('.pins text')).toHaveText(['1','2'])
  await expect(chart.getByRole('button',{name:'비교 B 지도'})).toHaveAttribute('aria-pressed','true')
  await click('결과 저장')
  await expect(modal.getByRole('button',{name:'현재 격자 GeoPackage'})).toHaveCount(0)
  const repeated=page.waitForEvent('download')
  await click('전체 시간 CSV')
  const again=await readFile(await (await repeated).path(),'utf8')
  expect(again).not.toMatch(/지점 [123]|서울 시청|가상길|건물 예시|https?:|BOX\(/)
  await click('시간 지도')
  await expect(modal.locator('.pins text')).toHaveCount(0)
  expect(areas).not.toMatch(/서울 시청|가상길|건물 예시|https?:|BOX\(/)
  expect(await page.evaluate(()=>(window as any).requests.length)).toBe(1)
  expect(text).not.toMatch(/서울 시청|가상길|건물 예시|https?:|BOX\(/)
})

test('통합건물 높이를 반영하고 사용자가 요청한 중심 학구와 로드뷰 한 지점만 연결한다',async({page,baseURL})=>{
  await streetFixture(page,baseURL,'street')
  const modal=page.getByRole('dialog',{name:'3D 거리 상세'})
  const btn=(name:string)=>modal.getByRole('button',{name,exact:true})
  await modal.getByLabel('지역 바로가기').selectOption({label:'부산 해운대'})
  await expect(modal.locator('.source')).toContainText('등록 높이 1개',{timeout:15000})
  const canvas=modal.locator('.viewport canvas')
  await canvas.click({position:{x:440,y:280}})
  await expect(modal.locator('.info')).toContainText('등록 높이 12.6m')
  await expect(modal.locator('.info')).toContainText('건축면적 123.46㎡')
  await expect(modal.locator('.info')).toContainText('연면적 313.46㎡')
  await expect(modal.locator('.info')).toContainText('사용승인 2012-06-04')
  await expect(modal.locator('.info')).not.toContainText('미출력')
  await btn('건물 확대').click()
  await expect(modal.locator('.info')).not.toContainText('연면적')
  await btn('건물 정보 펼치기').click()
  await expect(modal.locator('.info')).toContainText('연면적 313.46㎡')
  await expect(modal.locator('.info')).toContainText('건물 예시')
  await btn('거리뷰').click()
  await expect(modal.getByLabel('로드뷰 위치')).toHaveValue('building')
  await btn('건물 정보 닫기').click()
  await expect(modal.getByLabel('로드뷰 위치')).toHaveValue('center')
  await btn('거리뷰 닫기').click()
  await btn('통학로').click()
  await canvas.click({position:{x:440,y:280}})
  await expect(modal.getByRole('region',{name:'통학로 거리'})).toContainText('외벽')
  await canvas.click({position:{x:330,y:341}})
  await canvas.click({position:{x:550,y:341}})
  await btn('그리기 완료').click()
  await expect(modal.getByRole('region',{name:'통학로 거리'})).toContainText('2점')
  await btn('초등 통학구역').click()
  await expect(modal.getByText(/예시학구/)).toBeVisible()
  expect(await page.evaluate(()=>(window as any).requests.at(-1))).toBe('POINT(129.1603000 35.1587000)')
  expect(await page.evaluate(()=>(window as any).layers)).toEqual(['WFS','LT_C_DESCH'])
  await btn('거리뷰').click()
  await modal.getByLabel('로드뷰 위치').selectOption('end')
  await page.evaluate(()=>{(window as any).open=(...args:unknown[])=>{(window as any).opened=args}})
  await btn('카카오 로드뷰 열기').click()
  const [url,target,policy]=await page.evaluate(()=>(window as any).opened)
  expect(url).toMatch(/^https:\/\/map\.kakao\.com\/link\/roadview\/35\.\d{6},129\.\d{6}$/)
  expect(target).toBe('_blank')
  expect(policy).toBe('noopener,noreferrer')
  await btn('거리뷰 닫기').click()
  await btn('다른 지역').click()
  await expect(modal.getByRole('region',{name:'통학로 거리'})).toHaveCount(0)
})

// 해운대의 임의 도형 두 개로 누락과 중복을 함께 재현한다. 첫 외곽은 WFS와 같다.
async function supplement(page:Page,worker=false){
  const hash=(b:Buffer)=>createHash('sha256').update(b).digest('hex')
  const block=(id:number,x:number)=>[id,0,0,[[x,35158550,x+300,35158550,x+300,35158850,x,35158850,x,35158550]],1,9.3]
  const tile=gzipSync(JSON.stringify([block(1,129160220),block(2,129160890)]))
  const index=Buffer.from(JSON.stringify({version:2,release:'2026-12-16.0',count:10000,skipped:0,
    heights:{record:0,floors:0,satellite:10000,assumed:0},footprints:{osm:0,eastAsia:10000,overture:0},
    tiles:{'1291-351':hash(tile)}}))
  const paths:string[]=[]
  const files:Record<string,Buffer>={'buildings/1291-351.bin':tile,'buildings/index.json':index,
    'index.json':Buffer.from(JSON.stringify({version:1,built:'2026-12-18',buildings:hash(index)}))}
  await (worker?page.context():page).route('**/korea/**',route=>{
    const req=route.request(),key=req.url().split('/korea/')[1]
    paths.push(key)
    if(req.headers().cookie||req.headers().referer||!files[key])return route.abort()
    return route.fulfill({body:files[key],contentType:'application/octet-stream'})
  })
  return paths
}

test('브이월드에 일부만 있는 구역은 공개 외곽을 자동 대조하고 이름과 등록 높이를 보존한다',async({page,baseURL})=>{
  const paths=await supplement(page)
  await streetFixture(page,baseURL,'street')
  const modal=page.locator('dialog.street-dialog')
  expect(paths).toEqual([])
  await modal.getByLabel('지역 바로가기').selectOption({label:'부산 해운대'})
  const label=modal.locator('.source')
  await expect(label).toContainText('자동 보완 외곽 1개',{timeout:13000})
  await expect(label).toContainText('등록 높이 1개')
  await modal.getByRole('button',{name:'높이 근거'}).click()
  await expect(modal.locator('.height-key')).toContainText('위성 추정 1개')
  await expect(modal.locator('.height-key')).toContainText('명시 높이 1개')
  expect(paths).toEqual(['index.json','buildings/index.json','buildings/1291-351.bin'])
  expect(await page.evaluate(()=>(window as any).layers)).toEqual(['WFS'])
})

test('브이월드 외곽이 하나도 없는 지점도 공개 건물로 침수 실험을 시작한다',async({page,baseURL})=>{
  await supplement(page)
  await streetFixture(page,baseURL,'flood')
  await page.evaluate(()=>{(window as any).emptyArea=true})
  const modal=page.locator('dialog.street-dialog')
  await modal.getByLabel('지역 바로가기').selectOption({label:'부산 해운대'})
  await modal.getByRole('button',{name:'침수 시뮬레이션 시작'}).click()
  await expect(modal).toContainText('자동 보완 외곽 2개',{timeout:13000})
  await expect(modal).toContainText('위성 추정 2개')
  await expect(modal.getByTestId('wet')).toBeVisible()
})

test('기본 3D 지도에서도 선택한 중심의 건물 보완을 한 번에 열고 원본으로 돌아간다',async({page,baseURL})=>{
  await streetFixture(page,baseURL,'3d')
  await expect(page.locator('.map')).toHaveAttribute('data-ready','true')
  expect(await page.evaluate(()=>(window as any).requests)).toEqual([])
  await page.getByRole('button',{name:'건물 보완',exact:true}).click({timeout:4000})
  const modal=page.locator('dialog.street-dialog')
  await expect(modal.locator('.source')).toContainText('등록 높이 1개',{timeout:12000})
  await expect(modal.getByRole('button',{name:'도시 전경'})).toHaveAttribute('aria-pressed','true')
  expect(await page.evaluate(()=>(window as any).layers)).toEqual(['WFS'])
  await modal.getByRole('button',{name:'브이월드 원본 3D'}).click()
  await expect(modal).toHaveCount(0)
})

test('공개 건물 확인 중 지도를 닫으면 요청을 취소하고 뒤늦은 결과를 표시하지 않는다',async({page,baseURL})=>{
  await streetFixture(page,baseURL,'street')
  let release!:()=>void
  const hold=new Promise<void>(resolve=>{release=resolve})
  await page.route('**/korea/index.json',async route=>{await hold;await route.abort().catch(()=>{})})
  const pending=page.waitForRequest('**/korea/index.json',{timeout:6000})
  const modal=page.locator('dialog.street-dialog')
  try{
    await modal.getByLabel('지역 바로가기').selectOption({label:'부산 해운대'})
    await pending
    const failed=page.waitForEvent('requestfailed',{predicate:req=>req.url().endsWith('/korea/index.json'),timeout:4000})
    await modal.getByRole('button',{name:'지도 복귀'}).click()
    await failed
    await expect(modal).toHaveCount(0)
  }finally{release()}
})

// SDK가 지형을 그리고 나서 나중에 원본 건물을 올리는 상황도 시험한다.
async function depthFixture(page:Page,baseURL:string|undefined){
  await streetFixture(page,baseURL,'3d')
  const paths=await supplement(page,true)
  await expect(page.locator('.map')).toHaveAttribute('data-ready','true')
  const sdk=page.frameLocator('iframe.vworld').locator('body')
  await sdk.evaluate(()=>{
    const w=window as any,c=w.Cesium,v=w.viewer,s=v.scene
    const groups=w.groups=new Set()
    v.dataSources={add:(g:any)=>{groups.add(g);return g},remove:(g:any)=>groups.delete(g)}
    c.CustomDataSource=class{
      show=true
      entities={values:[] as any[],add:(o:any)=>this.entities.values.push(o)}
    }
    c.PolygonHierarchy=class{constructor(public positions:unknown,public holes:unknown){}}
    c.Cartesian2=class{constructor(public x:number,public y:number){}}
    c.Cartesian3.fromDegrees=(lon:number,lat:number,height:number)=>({lon,lat,height})
    c.Cartesian3.fromDegreesArray=(a:number[])=>a
    c.Cartesian3.distance=(a:any,b:any)=>a?.height==null||b?.height==null?310:Math.abs(a.height-b.height)
    c.Cartographic.fromDegrees=c.Cartesian3.fromDegrees
    c.Cartographic.fromCartesian=(p:any)=>({longitude:p.lon??129.1603,latitude:p.lat??35.1587,height:p.height})
    s.canvas.clientWidth=900
    s.globe.getHeight=()=>35
    s.globe.tilesLoaded=true
    s.pickPositionSupported=true
    s.cartesianToCanvasCoordinates=(p:any)=>({...p,x:450+(p.lon-129.1603)*90000,y:300})
    s.pickPosition=(p:any)=>w.unknown?undefined:{...p,height:w.full||p.x<480?50:35}
    v.camera.heading=0
    v.camera.positionWC={}
    v.camera.directionWC={}
  })
  return {paths,sdk,count:()=>sdk.evaluate(()=>Array.from((window as any).groups as Set<any>)
    .filter(g=>g.show).reduce((n:number,g:any)=>n+g.entities.values.length,0))}
}

test('3D 지도의 이동과 확대가 지면만 보이는 건물만 채우고 원본·축소·끄기에 맞춰 정리한다',async({page,baseURL})=>{
  const {sdk,paths,count}=await depthFixture(page,baseURL)
  const btn=(name:string)=>page.getByRole('button',{name,exact:true})
  expect(paths).toEqual([])
  await page.getByLabel('전국 주요 시점').selectOption({label:'부산 해운대'})
  await btn('확대').click()
  await btn('확대').click()
  await expect.poll(count,{timeout:8000}).toBe(1)
  const status=page.locator('.globe-fill')
  await expect(status).toContainText('1개')
  await expect(page.locator('dialog.street-dialog')).toHaveCount(0)
  expect(paths).toEqual(['index.json','buildings/index.json','buildings/1291-351.bin'])
  expect(await page.evaluate(()=>(window as any).requests)).toEqual([])
  await sdk.evaluate(()=>{const w=window as any;w.full=true;w.moving();w.stopped()})
  await expect.poll(count).toBe(0)
  await expect(status).toContainText('추가 없음')
  await sdk.evaluate(()=>{const w=window as any;w.full=false;w.moving();w.stopped()})
  await expect.poll(count,{timeout:8000}).toBe(1)
  expect(paths.filter(p=>p.endsWith('.bin'))).toHaveLength(1)
  await btn('건물').click()
  await expect.poll(count).toBe(0)
  await expect(status).toHaveCount(0)
  await btn('건물').click()
  await expect.poll(count,{timeout:8000}).toBe(1)
  await page.getByLabel('전국 주요 시점').selectOption({label:'전국'})
  await expect.poll(count).toBe(0)
  await expect(status).toHaveCount(0)
})

test('깊이 판독 불가나 건물 파일 오류는 지도를 닫거나 건물을 임의 추가하지 않는다',async({page,baseURL})=>{
  const {sdk,count}=await depthFixture(page,baseURL)
  await sdk.evaluate(()=>{(window as any).unknown=true})
  await page.getByLabel('전국 주요 시점').selectOption({label:'부산 해운대'})
  await page.getByRole('button',{name:'확대',exact:true}).click()
  await expect(page.locator('.globe-fill')).toContainText('판독',{timeout:9500})
  expect(await count()).toBe(0)
  await page.context().route('**/korea/**',route=>route.abort())
  await page.getByRole('button',{name:'건물',exact:true}).click()
  await page.getByRole('button',{name:'건물',exact:true}).click()
  await expect(page.locator('.globe-fill')).toContainText('자료',{timeout:9000})
  expect(await count()).toBe(0)
  await expect(page.locator('iframe.vworld')).toBeVisible()
})

test('타일이 준비될 때까지 보류하고 준비 직전에 취소한 구역의 건물은 지도에 남기지 않는다',async({page,baseURL})=>{
  const {sdk,count,paths}=await depthFixture(page,baseURL)
  await sdk.evaluate(()=>{(window as any).viewer.scene.globe.tilesLoaded=false})
  const region=page.getByLabel('전국 주요 시점')
  await region.selectOption({label:'부산 해운대'})
  await expect.poll(()=>paths.length).toBe(3)
  await expect(page.locator('.globe-fill')).toContainText('지형 대기',{timeout:7000})
  expect(await count()).toBe(0)
  await region.selectOption({label:'전국'})
  await sdk.evaluate(()=>{(window as any).viewer.scene.globe.tilesLoaded=true})
  await expect(page.locator('.globe-fill')).toHaveCount(0)
  await region.selectOption({label:'부산 해운대'})
  await expect.poll(count,{timeout:8000}).toBe(1)
  const toggle=page.getByRole('button',{name:'누락 건물 자동 보완'})
  await toggle.click()
  await expect.poll(count).toBe(0)
  await page.getByRole('button',{name:'확대',exact:true}).click()
  await expect(toggle).toHaveAttribute('aria-pressed','false')
  await toggle.click()
  await expect.poll(count,{timeout:8000}).toBe(1)
  await page.getByRole('button',{name:'2D',exact:true}).click()
  await expect(page.locator('iframe.vworld')).toHaveCount(0)
})

test('지형이 다시 도착하면 원본 깊이를 한 번 더 확인하고 새 타일 알림이 계속돼도 반복하지 않는다',async({page,baseURL})=>{
  const {sdk,count}=await depthFixture(page,baseURL)
  await page.getByLabel('전국 주요 시점').selectOption({label:'부산 해운대'})
  await expect.poll(count,{timeout:9000}).toBe(1)
  await sdk.evaluate(()=>{const w=window as any;w.changed(1);w.changed(0)})
  await expect.poll(count).toBe(0)
  await expect.poll(count,{timeout:9000}).toBe(1)
  expect(await sdk.evaluate(()=>{
    const w=window as any
    w.changed(2);w.changed(0)
    return w.groups.size
  })).toBe(1)
})

test('통학로의 긴 외벽 안내 뒤에도 화면 아래쪽에 경로를 그릴 공간을 남긴다',async({page,baseURL})=>{
  await streetFixture(page,baseURL,'street')
  const modal=page.getByRole('dialog',{name:'3D 거리 상세'})
  await modal.getByLabel('지역 바로가기').selectOption({label:'부산 해운대'})
  await expect(modal.locator('.source')).toContainText('등록 높이 1개',{timeout:15000})
  await modal.getByRole('button',{name:'통학로',exact:true}).click()
  const path=modal.getByRole('region',{name:'통학로 거리'})
  const canvas=modal.locator('.viewport canvas')
  await canvas.click({position:{x:440,y:280}})
  await expect(path).toContainText('외벽')
  for(const [width,height] of [[880,560],[390,844],[320,568],[740,360]]){
    await page.setViewportSize({width,height})
    const panel=await path.evaluate(el=>({
      top:el.getBoundingClientRect().top,
      overflow:el.scrollWidth-el.clientWidth
    }))
    expect(panel.top).toBeGreaterThan(height*.62)
    expect(panel.overflow).toBeLessThanOrEqual(1)
    await expect(path.getByRole('button',{name:'그리기 완료'})).toBeVisible()
    const zones=path.getByRole('button',{name:'초등 통학구역'})
    await zones.focus()
    await expect(zones).toBeInViewport()
    await path.getByRole('button',{name:'통학로 닫기'}).focus()
    await expect(path.getByRole('button',{name:'통학로 닫기'})).toBeInViewport()
  }
})

test('로컬 지도 시험은 Vue 범위 스타일만 보존하고 검색어와 외부 출처는 전달하지 않는다',()=>{
  const base='http://127.0.0.1:5179/'
  const path='src/design/components/street/StreetTools.css'
  const style='?vue&type=style&index=0&src=abc123&scoped=abc123&lang.css'
  expect(localAssetUrl(new URL(path+style,'https://example.org'),base)).toBe(base+path+style)
  for(const suffix of [style+'&query=hidden',style.replace('scoped=abc','scoped=def'),'?query=hidden']){
    expect(localAssetUrl(new URL(path+suffix,'https://example.org'),base)).toBe(base+path)
  }
  expect(new URL(localAssetUrl(new URL('https://example.org//elsewhere.invalid/file.css'),base)).origin).toBe(new URL(base).origin)
})

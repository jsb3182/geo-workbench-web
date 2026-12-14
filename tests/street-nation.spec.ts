import {expect,test} from '@playwright/test'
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

test('거리에서 지역을 바꾸면 새 좌표로만 조회하고 검색 실패 시 이전 결과를 재사용하지 않는다',async({page,baseURL})=>{
  test.setTimeout(55000)
  const base='https://geo-workbench-33r.pages.dev'
  const key=crypto.randomUUID()
  await page.context().route('**/*',async route=>{
    const url=new URL(route.request().url())
    if(url.origin!==base)return route.abort()
    if(url.pathname==='/map-config')return route.fulfill({json:{key}})
    if(url.pathname==='/vworld.html')return route.fulfill({contentType:'text/html',body:'<script>window.vw={CoordZ:class{},Direction:class{},CameraPosition:class{},Map:class{setOption(){} setMapId(){} setInitPosition(){} setLogoVisible(){} setNavigationZoomVisible(){} start(){}}}</script>'})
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
  await page.goto(base+'/#street',{waitUntil:'domcontentloaded'})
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

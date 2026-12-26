import {expect,test,type Page} from '@playwright/test'
import {createHash} from 'node:crypto'
import {gzipSync} from 'node:zlib'
import {readFile} from 'node:fs/promises'

async function fixture(page:Page,flat=false){
  const paths:string[]=[],leaks:string[]=[]
  const raw=Buffer.alloc(901*901*2)
  // 운영 형식대로 행의 첫 값은 절대 높이, 이후 값은 바로 왼쪽과의 차이다.
  for(let y=0;y<=900;y++){
    let last=0
    for(let x=0;x<=900;x++){
      const z=flat?43:Math.round(180+95*Math.sin(x/44)+52*Math.cos(y/55))
      raw.writeInt16LE(z-last,(y*901+x)*2)
      last=z
    }
  }
  const tile=gzipSync(raw)
  const digest=(v:Buffer)=>createHash('sha256').update(v).digest('hex')
  const bytes=(v:unknown)=>Buffer.from(JSON.stringify(v))
  const index=bytes({version:1,tiles:Object.fromEntries(Array.from({length:1088},(_,n)=>
    [(496+n%34)+'-'+(128+Math.floor(n/34)),digest(tile)]))})
  const meta=bytes({version:1,built:'2026-01-01',terrain:digest(index),buildings:digest(raw),overview:digest(raw)})
  await page.route(/vworld\.kr|\/map-config/,r=>r.abort())
  await page.route('**/korea/**',r=>{
    const req=r.request(),name=req.url().split('/korea/')[1]
    if(req.headers().cookie||req.headers().referer||name.includes('?')||name.includes('buildings'))leaks.push(name)
    paths.push(name)
    if(name==='overview.bin')return r.abort()
    return r.fulfill({body:name==='index.json'?meta:name==='terrain/index.json'?index:tile})
  })
  page.on('request',r=>{if(r.url().includes('18762')||r.url().includes('/req/search'))leaks.push('외부 조회')})
  return {paths,leaks}
}
test('챗봇에서 승인한 3D 지형과 2D 등고선·단면·GeoJSON이 같은 타일을 공유한다',async({page})=>{
  const {paths,leaks}=await fixture(page)
  await page.goto('/#chat')
  const ask=async(q:string)=>{const edit=page.locator('#analysis-query');await edit.fill(q);await edit.press('Enter')}
  await ask('강릉 2m 등고선 그려줘')
  await expect(page.locator('.conversation article').last()).toContainText('등고 간격')
  await ask('여기 등고선을 3D로 보여줘')
  const open=page.getByRole('button',{name:'3D 지형 열기'})
  await expect(open).toBeVisible()
  expect(paths).toEqual([])
  await open.click()
  const panel=page.getByRole('region',{name:'지형 분석'})
  const scene=panel.locator('canvas[data-scene="ready"]')
  await expect(scene).toBeVisible({timeout:15000})
  await expect(panel.getByRole('checkbox',{name:'등고선',exact:true})).toBeChecked()
  const tileCount=paths.length
  const switcher=panel.getByRole('checkbox',{name:'등고선',exact:true})
  for(const width of [320,390,1360]){
    await page.setViewportSize({width,height:900})
    const toggleBox=(await switcher.boundingBox())!
    const controls=(await panel.getByLabel('등고 간격').boundingBox())!
    expect(Math.abs(toggleBox.y+toggleBox.height/2-controls.y-controls.height/2)).toBeLessThan(12)
    expect(toggleBox.x+toggleBox.width).toBeLessThan(controls.x)
  }
  await panel.getByLabel('등고 간격').selectOption('10')
  await panel.getByLabel('높이 배율').selectOption('3')
  await panel.getByRole('button',{name:'오른쪽 회전'}).click()
  await panel.getByRole('button',{name:'지형 확대'}).click()
  await panel.getByRole('button',{name:'시점 초기화'}).click()
  await panel.getByRole('button',{name:'단면 그리기'}).click()
  const box=(await scene.boundingBox())!
  for(const x of [.40,.61])await scene.click({position:{x:x*box.width,y:.5*box.height}})
  await expect(panel).toContainText('2지점 경로')
  await expect(panel.getByRole('img',{name:'지형단면 그래프'})).toBeVisible()
  const file=page.waitForEvent('download')
  await panel.getByRole('button',{name:'등고선 GeoJSON 저장'}).click()
  const result=await file
  expect(result.suggestedFilename()).toBe('contours-10m.geojson')
  const data=JSON.parse(await readFile(await result.path(),'utf8'))
  expect(data.type).toBe('FeatureCollection')
  expect(data.features.length).toBeGreaterThan(3)
  for(const f of data.features){
    expect(f.properties.interval_m).toBe(10)
    expect(f.properties.elevation_m%10).toBe(0)
    expect(f.properties.elevation_m).toBeLessThan(350)
    expect(f.properties.attribution).toContain('Copernicus')
    expect(f.geometry.type).toBe('MultiLineString')
    for(const points of f.geometry.coordinates){
      if(points.length<2||points.some(([x,y]:number[])=>!(x>126&&x<128&&y>37&&y<38)))throw Error('등고선 좌표 오류')
    }
  }
  await panel.getByRole('button',{name:'2D',exact:true}).click()
  await expect(scene).toHaveCount(0)
  await expect(panel).toContainText('2지점 경로')
  await panel.getByRole('button',{name:'3D',exact:true}).click()
  await expect(scene).toBeVisible()
  for(const width of [320,390,1280]){
    await page.setViewportSize({width,height:810})
    await expect.poll(()=>panel.evaluate(n=>n.scrollWidth-n.clientWidth)).toBeLessThanOrEqual(1)
  }
  await panel.getByRole('checkbox',{name:'등고선',exact:true}).uncheck()
  await expect(panel.getByRole('button',{name:'등고선 GeoJSON 저장'})).toBeHidden()
  expect(paths.length).toBe(tileCount)
  expect(leaks).toEqual([])
})

test('평탄한 지형과 WebGL 미지원 환경은 2D를 유지하고 잘못된 등고선을 저장하지 않는다',async({page})=>{
  const errors:string[]=[]
  page.on('pageerror',e=>errors.push(e.message))
  await fixture(page,true)
  await page.addInitScript(()=>{
    const original=HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext=function(type,...args){return type.startsWith('webgl')?null:original.call(this,type,...args)}
  })
  await page.goto('/#terrain')
  await page.getByLabel('시도 및 섬 선택').selectOption('제주 한라산')
  await expect(page.getByLabel('경도',{exact:true})).toHaveValue('126.529')
  await page.getByRole('button',{name:'3D 지형·등고선'}).click()
  const panel=page.getByRole('region',{name:'지형 분석'})
  await expect(panel.getByText(/WebGL.*2D/)).toBeVisible()
  await expect(panel.getByRole('button',{name:'2D',exact:true})).toHaveAttribute('aria-pressed','true')
  await expect(panel.getByRole('button',{name:'등고선 GeoJSON 저장'})).toBeDisabled()
  await expect(panel).toContainText('이 간격에서 등고선이 없습니다')
  await expect(panel).toContainText('43.0 m')
  expect(errors).toEqual([])
})

test('장소·등고 간격·후속 경사 요청을 한 지점에 연결하고 승인 후에만 실제 격자값을 답한다',async({page})=>{
  const {paths,leaks}=await fixture(page,true)
  await page.setViewportSize({width:390,height:844})
  await page.goto('/#chat')
  const field=page.locator('#analysis-query')
  const ask=async(q:string)=>{await field.fill(q);await field.press('Enter')}
  const last=page.locator('.conversation article').last()
  await ask('제주 한라산 등고선을 20미터 간격으로 3D로 보여줘')
  await expect(last).toContainText('제주 한라산 · 등고 간격 20 m')
  await ask('그럼 간격을 50m로 바꿔줘')
  await expect(last).toContainText('제주 한라산 · 등고 간격 50 m')
  await expect(last).not.toContainText('43.0 m')
  expect(paths).toEqual([])
  await last.getByRole('button',{name:'3D 지형 열기'}).click()
  const panel=page.getByRole('region',{name:'지형 분석'})
  await expect(panel.getByLabel('등고 간격')).toHaveValue('50')
  await expect(panel.locator('.coords')).toContainText('126.529000')
  await expect(panel.locator('.coords')).toContainText('33.361700')
  await expect(panel.getByRole('button',{name:'3D',exact:true})).toHaveAttribute('aria-pressed','true')
  await page.getByRole('button',{name:'지도 복귀'}).click()
  await expect(last).toContainText('선택 지점 고도 43.0 m')
  await expect(last).toContainText('경사 0.0°')
  await expect(last).toContainText('2026-01-01')
  const count=paths.length
  await ask('그럼 경사는?')
  await expect(last).toContainText('제주 한라산')
  expect(paths).toHaveLength(count)
  await last.getByRole('button',{name:'지형 분석 열기'}).click()
  await expect(panel.getByRole('button',{name:'경사도',exact:true})).toHaveAttribute('aria-pressed','true')
  await expect(panel.locator('.coords')).toContainText('126.529000')
  await page.getByRole('button',{name:'지도 복귀'}).click()
  await page.getByRole('button',{name:'새 대화',exact:true}).click()
  await ask('거기 등고선 보여줘')
  await expect(last).toContainText('먼저')
  await expect(last.getByRole('button',{name:'등고선 지도 열기'})).toHaveCount(0)
  expect(leaks).toEqual([])
})

test('지원 밖 간격·지역·부정·삭제·복합 지형 명령은 지도 중심이나 검색으로 대신하지 않는다',async({page})=>{
  const {paths,leaks}=await fixture(page)
  await page.goto('/#chat')
  const field=page.locator('#analysis-query')
  for(const q of ['한라산 등고선 5m로 보여줘','10.5m 등고선','강릉이랑 남산 등고선','내 위치에서 3D 등고선 그려줘',
    '한라산 3D 지형 띄우지 마','등고선 저장하고 삭제해','백두산 등고선 보여줘','2 0m 등고선','한라산 경사도와 서울역 반경 500m']){
    await field.fill(q)
    await field.press('Enter')
    const last=page.locator('.conversation article').last()
    await expect(last.locator('strong').first()).toHaveText(q)
    await expect(last.getByRole('button',{name:/지형 열기|등고선 지도 열기|지형 분석 열기/})).toHaveCount(0)
    await expect(page.locator('section.check')).toHaveCount(0)
  }
  expect(paths).toEqual([])
  expect(leaks).toEqual([])
})

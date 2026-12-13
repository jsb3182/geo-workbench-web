import {test,expect,type Page} from '@playwright/test'
import init from 'sql.js'
import {readFile} from 'node:fs/promises'

const box=(x:number)=>({type:'Polygon',coordinates:[[[x,600000],[x,600010],[x+10,600010],[x+10,600000],[x,600000]]]})
const file=(name:string,x:number)=>({name:name+'.geojson',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({
  type:'FeatureCollection',crs:{properties:{name:'EPSG:5186'}},
  features:[{type:'Feature',geometry:null,properties:{구역:'빈 행'}},
    ...[x,x+40].map((left,i)=>({type:'Feature',id:String(i+100),geometry:box(left),
      properties:{구역:name+(i?'서쪽':'중앙'),코드:51+i,메모:'<b>개인속성</b>'}}))]
}))})
async function enter(page:Page){
  await page.goto('./#snap')
  await expect(page.locator('.map')).toHaveAttribute('data-ready','true')
  await page.getByLabel('경계 파일').setInputFiles([file('기준',200000),file('대상',200010.03)])
  await expect(page.getByText('2 / 8',{exact:true})).toBeVisible()
}
const button=(page:Page,name:string)=>page.getByRole('button',{name,exact:true})
test('표시 순서·투명도·숨김을 변경해도 검사 기준과 이력을 유지한다',async({page})=>{
  await enter(page)
  const anchor=page.getByRole('combobox',{name:'기준 레이어',exact:true})
  await anchor.selectOption('0')
  await button(page,'대상.geojson 위로').click()
  await expect(page.locator('.layer').first()).toContainText('대상.geojson')
  await button(page,'기준.geojson 표시').click()
  await expect(button(page,'기준.geojson 표시')).toHaveAttribute('aria-pressed','false')
  await page.getByLabel('대상.geojson 투명도').fill('65')
  await expect(anchor).toHaveValue('0')
  await button(page,'검사 시작').click()
  await expect(page.locator('.issue').first()).toContainText('대상.geojson ID 100 / 기준.geojson ID 100')
  await button(page,'이 경계 보정').click()
  await expect(button(page,'실행 취소')).toBeEnabled()
  await button(page,'기준.geojson 위로').click()
  await button(page,'기준.geojson 표시').click()
  await expect(page.getByLabel('대상.geojson 투명도')).toHaveValue('65')
  await button(page,'실행 취소').click()
  await expect(anchor).toHaveValue('0')
  await expect(page.locator('.issue').first()).toContainText('0.030 m')
  await button(page,'기준.geojson 삭제').click()
  await expect(page.getByLabel('대상.geojson 투명도')).toHaveValue('65')
})
test('속성표에서 검색·다중 선택하고 빈 행을 건너뛴 원래 도형과 속성만 꺼낸다',async({page})=>{
  const leaked:string[]=[]
  page.on('request',r=>{if(r.method()!=='GET'||decodeURI(r.url()).includes('개인속성'))leaked.push(r.method())})
  await enter(page)
  await button(page,'대상.geojson 속성표').click()
  const table=page.getByRole('region',{name:'속성표'})
  await expect(table.locator('tbody tr')).toHaveCount(3)
  await expect(table.locator('tbody b')).toHaveCount(0)
  await expect(table.getByText('<b>개인속성</b>',{exact:true}).first()).toBeVisible()
  await expect(table.getByLabel('1행 선택')).toBeDisabled()
  await table.getByLabel('검색 필드').selectOption({label:'구역'})
  await table.getByLabel('속성 검색').fill('서쪽')
  await expect(table.locator('tbody tr')).toHaveCount(1)
  await table.getByText('대상서쪽').click()
  await expect(table.getByLabel('3행 선택')).toBeChecked()
  await expect(page.locator('.map')).toHaveAttribute('data-selection','1')
  await table.getByLabel('속성 검색').fill('')
  await button(page,'검색 결과 선택').click()
  await expect(page.locator('.map')).toHaveAttribute('data-selection','2')
  await table.getByLabel('2행 선택').uncheck()
  await button(page,'대상.geojson 위로').click()
  const [d]=await Promise.all([page.waitForEvent('download'),button(page,'선택 GeoPackage').click()])
  const db=new (await init()).Database(await readFile(await d.path()))
  try{
    const data=db.exec('select gw_id,구역,geom from layer_1')[0].values
    expect(data).toHaveLength(1)
    expect(data[0].slice(0,2)).toEqual(['101','대상서쪽'])
    expect(Buffer.from(data[0][2] as Uint8Array).readDoubleLE(21)).toBeCloseTo(200050.03,6)
  }finally{db.close()}
  await button(page,'선택 해제').click()
  await expect(button(page,'선택 GeoPackage')).toBeDisabled()
  await button(page,'속성표 닫기').click()
  await expect(table).toBeHidden()
  expect(leaked).toEqual([])
})
test('작은 화면에서도 속성표와 지도를 함께 사용하고 선택한 면만 SHP로 저장한다',async({page})=>{
  await page.setViewportSize({width:390,height:820})
  await enter(page)
  await button(page,'기준.geojson 속성표').click()
  await expect(page.locator('.side')).toBeHidden()
  for(const width of [320,390]){
    await page.setViewportSize({width,height:820})
    expect(await page.locator('.find button').evaluateAll(buttons=>buttons.every(b=>b.scrollWidth<=b.clientWidth))).toBe(true)
  }
  await page.getByLabel('2행 선택').check()
  const [d]=await Promise.all([page.waitForEvent('download'),button(page,'선택 SHP').click()])
  const {unzipSync}=await import('fflate')
  const files=unzipSync(await readFile(await d.path()))
  const dbf=Object.keys(files).find(f=>f.endsWith('.dbf'))!
  expect(Buffer.from(files[dbf]).readUInt32LE(4)).toBe(1)
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390)
  await button(page,'속성표 닫기').click()
  await expect(page.locator('.map')).toHaveAttribute('data-selection','0')
})
test('도형을 지도에서 선택하고 확대해도 표의 원래 행을 유지한다',async({page})=>{
  const failures:string[]=[]
  page.on('pageerror',e=>failures.push(e.name))
  await enter(page)
  await button(page,'대상.geojson 속성표').click()
  await page.getByLabel('3행 선택').check()
  await button(page,'선택 영역 확대').click()
  const canvas=page.locator('.maplibregl-canvas')
  await expect(page.locator('.map')).toHaveAttribute('data-selection','1')
  await expect(async()=>{
    await canvas.click()
    await expect(page.getByLabel('3행 선택')).not.toBeChecked({timeout:600})
  }).toPass({timeout:5000})
  await canvas.click()
  await expect(page.getByLabel('3행 선택')).toBeChecked()
  if(process.env.VISUAL_QA)for(const width of [1440,1024,768,390,320]){
    await page.setViewportSize({width,height:840})
    if(width===390)await button(page,'작업 패널 열기 또는 닫기').click()
    await page.screenshot({path:'build/layer-'+width+'.png'})
  }
  expect(failures).toEqual([])
})
test('보정 전후 두 화면을 함께 확대하고 반대편에서도 이동·복원한다',async({page})=>{
  await enter(page)
  await button(page,'검사 시작').click()
  await button(page,'보정 전후 비교').click()
  const dialog=page.getByRole('dialog',{name:'보정 전후 비교'})
  const maps=dialog.locator('svg[viewBox][role=img]')
  await expect(maps).toHaveCount(2)
  const shared=async()=>{
    const first=await maps.first().getAttribute('viewBox')
    expect(first).toBeTruthy()
    await expect(maps.last()).toHaveAttribute('viewBox',first!)
    return first
  }
  const overview=await shared()
  await button(page,'오류 위치').click()
  const close=await shared()
  expect(close).not.toBe(overview)
  await maps.last().hover()
  await page.mouse.wheel(0,-100)
  await expect(maps.first()).not.toHaveAttribute('viewBox',close!)
  const zoom=await shared()
  await maps.first().hover()
  await page.mouse.down()
  await page.mouse.move(180,280,{steps:4})
  await page.mouse.up()
  expect(await shared()).not.toBe(zoom)
  await button(page,'두 면 전체').click()
  expect(await shared()).toBe(overview)
  if(process.env.VISUAL_QA)await page.screenshot({path:'build/diff.png'})
  await page.setViewportSize({width:390,height:820})
  await button(page,'오류 위치').click()
  await shared()
  if(process.env.VISUAL_QA)await page.screenshot({path:'build/diff-mobile.png'})
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(button(page,'이 경계 보정')).toBeEnabled()
})

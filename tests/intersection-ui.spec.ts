import {test,expect,type Page} from '@playwright/test'
import init from 'sql.js'
import {readFile,writeFile} from 'node:fs/promises'

const file=(name:string,start:number)=>({name:name+'.geojson',mimeType:'application/json',
  buffer:Buffer.from(JSON.stringify({type:'FeatureCollection',crs:{type:'name',properties:{name:'EPSG:5186'}},
    features:[{type:'Feature',geometry:null,properties:{}},...[start,start+20].map(x=>({
      type:'Feature',properties:{개인속성:'비공개측량값'},geometry:{type:'Polygon',coordinates:[[
        [x,600000],[x+10,600000],[x+10,600010],[x,600010],[x,600000]]]}
    }))]}))})
const button=(page:Page,name:string)=>page.getByRole('button',{name,exact:true})
async function open(page:Page,files:ReturnType<typeof file>[]){
  await page.goto('./#snap')
  await expect(page.locator('.map')).toHaveAttribute('data-ready','true')
  await page.getByLabel('경계 파일').setInputFiles(files)
  await expect(page.getByLabel('레이어 수')).toHaveText(files.length+' / 8')
  await button(page,'교차 영역 추출').click({timeout:5000})
  return page.getByRole('region',{name:'교차 영역 추출'})
}
test('교차 결과는 별도 레이어와 GeoPackage로 남고 원본·빈 행·개인 속성을 보호한다',async({page})=>{
  test.setTimeout(60000)
  const failures:string[]=[]
  page.on('pageerror',e=>failures.push(e.name))
  page.on('request',r=>{
    if(r.method()==='POST'||decodeURI(r.url()).includes('비공개측량값'))failures.push(r.method())
  })
  const files=[file('입력',200000),file('덮개',200005)]
  const tool=await open(page,files)
  await button(page,'교차 계산').click()
  await expect(tool).toContainText('2건')
  await expect(tool).toContainText('100 m²')
  await expect(page.getByLabel('레이어 수')).toHaveText('2 / 8')
  await button(page,'교차 결과 표시').click()
  await expect(button(page,'교차 결과 표시')).toHaveAttribute('aria-pressed','false')
  await button(page,'교차 결과 확대').click()
  await expect(button(page,'교차 결과 표시')).toHaveAttribute('aria-pressed','true')
  await page.getByLabel('교차 결과 투명도').fill('60')
  const [d]=await Promise.all([page.waitForEvent('download'),button(page,'교차 결과 GeoPackage').click()])
  const data=await readFile(await d.path())
  if(process.env.CHECK_QGIS==='1'){
    for(const [i,f] of files.entries())await writeFile('build/p19-input-'+i+'.geojson',f.buffer)
    await writeFile('build/p19-result.gpkg',data)
  }
  const db=new (await init()).Database(data)
  try{
    expect(db.exec('select row_a,row_b,area_m2 from layer_1 order by fid')[0].values).toEqual([[2,2,50],[3,3,50]])
    expect(db.exec('select srs_id from gpkg_geometry_columns')[0].values).toEqual([[5186]])
    expect(data.includes('비공개측량값')).toBe(false)
  }finally{db.close()}
  await button(page,'교차 결과 삭제').click()
  await expect(page.locator('.layer-list .layer')).toHaveCount(2)
  await expect(button(page,'교차 결과 표시')).toHaveCount(0)
  expect(failures).toEqual([])
})
test('두 속성표에서 따로 고른 면만 교차하며 빈 결과와 좌표계 변경 뒤에 이전 결과를 남기지 않는다',async({page})=>{
  const tool=await open(page,[file('입력',200000),file('덮개',200005)])
  const choose=async(name:string,n:number)=>{
    await button(page,name+'.geojson 속성표').click()
    await page.getByLabel(n+'행 선택').check()
    await button(page,'속성표 닫기').click()
  }
  await page.getByLabel('A 범위').selectOption('selected')
  await expect(button(page,'교차 계산')).toBeDisabled()
  await choose('입력',2)
  await choose('덮개',3)
  await page.getByLabel('B 범위').selectOption('selected')
  await button(page,'교차 계산').click()
  await expect(tool).toContainText('겹치는 면이 없습니다')
  await expect(button(page,'교차 결과 GeoPackage')).toHaveCount(0)
  await page.getByLabel('B 범위').selectOption('all')
  await button(page,'교차 계산').click()
  await expect(tool).toContainText('50 m²')
  await button(page,'덮개.geojson 위로').click()
  await expect(page.getByLabel('A 입력 레이어')).toHaveValue('0')
  await page.getByLabel('덮개.geojson 좌표계').selectOption('4326')
  await expect(button(page,'교차 결과 표시')).toHaveCount(0)
  await expect(button(page,'교차 계산')).toBeDisabled()
})
test('잘못된 교차 입력은 진단하고 계산 요청과 원본 값이 밖으로 나가지 않는다',async({page})=>{
  const bad=file('자기교차',200000)
  const fc=JSON.parse(bad.buffer.toString())
  fc.features[1].geometry.coordinates=[[[200000,600000],[200010,600010],[200000,600010],[200010,600000],[200000,600000]]]
  bad.buffer=Buffer.from(JSON.stringify(fc))
  const tool=await open(page,[bad,file('기준',200005)])
  const run=button(page,'교차 계산')
  await page.getByLabel('B 입력 레이어').selectOption('0')
  await expect(run).toBeDisabled()
  await expect(tool).toContainText('서로 다른')
  await page.getByLabel('B 입력 레이어').selectOption('1')
  // 외부 타일 요청을 분리해 도형 처리 자체의 통신을 확인한다.
  const sample=button(page,'예제')
  if(await sample.getAttribute('aria-pressed')!=='true'){
    await sample.click()
    await expect(page.locator('.map')).toHaveAttribute('data-ready','true')
  }
  const calls:string[]=[]
  page.on('request',r=>{
    if(r.method()!=='GET'||['fetch','xhr','ping','websocket'].includes(r.resourceType())||r.url().includes(encodeURIComponent('비공개측량값')))calls.push(r.resourceType())
  })
  await run.click()
  await expect(tool).toContainText('경계 유효성')
  await expect(button(page,'교차 결과 GeoPackage')).toHaveCount(0)
  await button(page,'A 속성표 열기').click()
  await page.getByLabel('3행 선택').check()
  await button(page,'속성표 닫기').click()
  await page.getByLabel('A 범위').selectOption('selected')
  await run.click()
  await expect(tool).toContainText('50 m²')
  expect(calls).toEqual([])
})

test('레이어 8개를 유지하고 좁은 화면에서 교차 결과를 조절한다',async({page})=>{
  const tool=await open(page,Array.from({length:8},(_,i)=>file('경계'+i,200000+i)))
  await page.getByLabel('B 입력 레이어').selectOption('7')
  await button(page,'교차 계산').click()
  await expect(tool).toContainText('60 m²')
  for(const width of [390,320,1024]){
    await page.setViewportSize({width,height:800})
    if(!await page.locator('.side').isVisible())await button(page,'작업 패널 열기 또는 닫기').click()
    await expect(tool).toBeVisible()
    expect(await tool.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2)
  }
  await button(page,'경계7.geojson 삭제').click()
  await expect(button(page,'교차 결과 표시')).toHaveCount(0)
  await expect(page.getByLabel('레이어 수')).toHaveText('7 / 8')
})

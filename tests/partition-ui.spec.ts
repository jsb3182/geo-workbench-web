import {test,expect,type Page} from '@playwright/test'
import {readFile,writeFile} from 'node:fs/promises'
import init from 'sql.js'

const file=(name:string,boxes:number[][])=>({name:name+'.geojson',mimeType:'application/json',
  buffer:Buffer.from(JSON.stringify({type:'FeatureCollection',crs:{type:'name',properties:{name:'EPSG:5186'}},
    features:[{type:'Feature',geometry:null,properties:{}},...boxes.map(([x,w])=>({
      type:'Feature',properties:{설명:'외부전송제외'},geometry:{type:'Polygon',coordinates:[[
        [x,0],[x+w,0],[x+w,10],[x,10],[x,0]].map(([a,b])=>[200000+a,600000+b])]}
    }))]}))})
const button=(page:Page,name:string)=>page.getByRole('button',{name,exact:true})
const result=(page:Page,name:string)=>page.getByRole('region',{name:name+' 결과',exact:true})
const files=[file('토지',[[0,10],[20,10],[40,10],[60,10]]),file('사업',[[2,4],[4,4],[20,10],[50,10]])]
async function start(page:Page,action:string){
  await page.goto('./#snap')
  await button(page,'예제').click()
  await expect(page.locator('.map')).toHaveAttribute('data-ready','true')
  await page.getByLabel('경계 파일').setInputFiles(files)
  await expect(page.getByLabel('레이어 수')).toHaveText('2 / 8')
  await button(page,action).click({timeout:5000})
}
test('잘라내기와 차집합은 별도 레이어로 표시하며 원본 속성 없이 각각 내보낸다',async({page})=>{
  test.setTimeout(65000)
  const issues:string[]=[]
  page.on('pageerror',e=>issues.push(e.name))
  await start(page,'잘라내기')
  page.on('request',r=>{
    if(r.method()!=='GET'||r.url().includes(encodeURIComponent('외부전송제외'))||
      (['fetch','xhr','ping','websocket'].includes(r.resourceType())&&!new URL(r.url()).pathname.endsWith('.wasm')))issues.push(r.resourceType())
  })
  await button(page,'잘라내기 계산').click()
  await expect(result(page,'잘라내기')).toContainText('2건 · 160 m²')
  await expect(result(page,'차집합')).toContainText('3건 · 240 m²')
  await expect(page.locator('.cross')).toContainText('A 4건 · 400 m²')
  await button(page,'잘라내기 결과 표시').click()
  await expect(button(page,'잘라내기 결과 표시')).toHaveAttribute('aria-pressed','false')
  await expect(button(page,'차집합 결과 표시')).toHaveAttribute('aria-pressed','true')
  await page.getByLabel('차집합 결과 투명도').fill('65')
  await button(page,'잘라내기 결과 확대').click()
  await expect(button(page,'잘라내기 결과 표시')).toHaveAttribute('aria-pressed','true')
  await expect(page.getByLabel('차집합 결과 투명도')).toHaveValue('65')
  const SQL=await init()
  for(const [title,name,rows] of [
    ['잘라내기','clip',[[2,60,100],[3,100,100]]],
    ['차집합','difference',[[2,40,100],[4,100,100],[5,100,100]]]
  ] as const){
    const [d]=await Promise.all([page.waitForEvent('download'),button(page,title+' 결과 GeoPackage').click()])
    expect(d.suggestedFilename()).toBe(title+'.gpkg')
    const bytes=await readFile(await d.path())
    const db=new SQL.Database(bytes)
    try{
      expect(db.exec('select row_a,area_m2,source_m2 from layer_1 order by fid')[0].values).toEqual(rows)
      expect(db.exec('select srs_id from gpkg_geometry_columns')[0].values).toEqual([[5186]])
      expect(bytes.includes('외부전송제외')).toBe(false)
    }finally{db.close()}
    if(process.env.CHECK_QGIS==='1')await writeFile('build/p20-'+name+'.gpkg',bytes)
  }
  if(process.env.CHECK_QGIS==='1')for(const [i,f] of files.entries())await writeFile('build/p20-input-'+i+'.geojson',f.buffer)
  await button(page,'잘라내기 결과 삭제').click()
  await expect(result(page,'잘라내기')).toHaveCount(0)
  await expect(result(page,'차집합')).toBeVisible()
  await button(page,'차집합 결과 삭제').click()
  await expect(page.locator('.layer-list .layer')).toHaveCount(2)
  expect(issues).toEqual([])
})
test('선택한 A와 B만 처리하고 완전 포함·비접촉 및 선택 변경을 구별한다',async({page})=>{
  await start(page,'차집합')
  for(const [side,n] of [['A',3],['B',4]] as const){
    await page.getByLabel(side+' 범위').selectOption('selected')
    await expect(button(page,'차집합 계산')).toBeDisabled()
    await button(page,side+' 속성표 열기').click()
    await page.getByLabel(n+'행 선택').check()
    await button(page,'속성표 닫기').click()
  }
  await button(page,'차집합 계산').click()
  await expect(page.locator('.cross')).toContainText('B 밖에 남는 면이 없습니다')
  await expect(result(page,'잘라내기')).toContainText('1건 · 100 m²')
  await expect(button(page,'차집합 결과 GeoPackage')).toHaveCount(0)
  await button(page,'B 속성표 열기').click()
  await page.getByLabel('4행 선택').uncheck()
  await page.getByLabel('2행 선택').check()
  await button(page,'속성표 닫기').click()
  await expect(result(page,'잘라내기')).toHaveCount(0)
  await button(page,'차집합 계산').click()
  await expect(result(page,'차집합')).toContainText('1건 · 100 m²')
  await expect(page.locator('.cross')).toContainText('B 안에 겹치는 면이 없습니다')
  await button(page,'교차 영역 추출').click()
  await expect(result(page,'차집합')).toHaveCount(0)
  await button(page,'교차 계산').click()
  await expect(page.locator('.cross')).toContainText('겹치는 면이 없습니다')
})
test('작은 화면에서도 두 결과를 구별하고 입력 삭제 뒤에는 지운다',async({page})=>{
  await start(page,'차집합')
  await button(page,'차집합 계산').click()
  await expect(result(page,'차집합')).toContainText('3건 · 240 m²')
  for(const width of [320,390,760,1270]){
    await page.setViewportSize({width,height:740})
    if(!await page.locator('.side').isVisible())await button(page,'작업 패널 열기 또는 닫기').click()
    await expect(page.locator('.cross')).toBeVisible()
    expect(await page.locator('.cross').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2)
  }
  await button(page,'사업.geojson 삭제').click()
  await expect(button(page,'차집합')).toHaveCount(0)
  await expect(result(page,'차집합')).toHaveCount(0)
  await expect(result(page,'잘라내기')).toHaveCount(0)
  await expect(button(page,'디졸브')).toBeVisible()
  await expect(page.locator('.connection')).toContainText('4개 객체')
})

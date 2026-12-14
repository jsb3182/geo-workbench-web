import {test,expect,type Page} from '@playwright/test'
import {readFile,writeFile} from 'node:fs/promises'
import init from 'sql.js'

function file(name:string,groups:(string|null)[],offsets=groups.map((_,i)=>i*20)){
  return {name:name+'.geojson',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({
    type:'FeatureCollection',crs:{type:'name',properties:{name:'EPSG:5186'}},
    features:groups.map((지목,i)=>({
      type:'Feature',properties:{지목,비공개:'외부전송제외'},geometry:{type:'Polygon',coordinates:[
        [[0,0],[10,0],[10,10],[0,10],[0,0]].map(([x,y])=>[200000+x+offsets[i],600000+y])
      ]}
    }))
  }))}
}
const land=file('필지',['대','대','전','대',null,null],[0,5,10,40,60,65])
const button=(p:Page,name:string)=>p.getByRole('button',{name,exact:true})
const answer=(p:Page)=>p.getByRole('region',{name:'디졸브 결과',exact:true})
const field=(p:Page)=>p.getByLabel('디졸브 기준 열',{exact:true})
const calculate=(p:Page)=>button(p,'디졸브 계산').click()
async function start(p:Page,files=[land]){
  await p.goto('./#snap')
  await button(p,'예제').click()
  await expect(p.locator('.map')).toHaveAttribute('data-ready','true')
  await p.getByLabel('경계 파일').setInputFiles(files)
  await expect(p.getByLabel('레이어 수')).toHaveText(files.length+' / 8')
  await button(p,'디졸브').click({timeout:4000})
}

test('한 레이어에서 디졸브한 그룹과 전체 합집합을 구분하고 기준값만 저장한다',async({page})=>{
  const issues:string[]=[]
  page.on('pageerror',e=>issues.push(e.name))
  await start(page)
  await expect(button(page,'교차 영역 추출')).toHaveCount(0)
  page.on('request',r=>{
    if(r.method()!=='GET'||r.url().includes(encodeURIComponent('외부전송제외'))||
       (['fetch','xhr','ping','websocket'].includes(r.resourceType())&&!new URL(r.url()).pathname.endsWith('.wasm')))issues.push(r.resourceType())
  })
  await field(page).selectOption({label:'지목'})
  await calculate(page)
  const result=answer(page)
  await expect(result).toContainText('3건 · 500 m²')
  await expect(result).toContainText('빈 값')
  await expect(result).toContainText('그룹 간 중복')
  await button(page,'디졸브 결과 표시').click()
  await expect(button(page,'디졸브 결과 표시')).toHaveAttribute('aria-pressed','false')
  await button(page,'1번째 그룹 확대').click()
  await expect(button(page,'디졸브 결과 표시')).toHaveAttribute('aria-pressed','true')
  await expect(button(page,'1번째 그룹 확대')).toHaveAttribute('aria-pressed','true')
  await button(page,'디졸브 결과 확대').click()
  await expect(button(page,'1번째 그룹 확대')).toHaveAttribute('aria-pressed','false')
  const SQL=await init()
  for(const [name,values] of [
    ['groups',[['대','string',3,300,250,50],['전','string',1,100,100,0],[null,'empty',2,200,150,50]]],
    ['all',[[null,'all',6,600,450,150]]]
  ] as const){
    if(name==='all'){
      await field(page).selectOption({index:0})
      await expect(result).toHaveCount(0)
      await calculate(page)
      await expect(result).toContainText('1건 · 450 m²')
    }
    const [download]=await Promise.all([page.waitForEvent('download'),button(page,'디졸브 결과 GeoPackage').click()])
    expect(download.suggestedFilename()).toBe('디졸브.gpkg')
    const bytes=await readFile(await download.path())
    expect(bytes.includes('외부전송제외')).toBe(false)
    const db=new SQL.Database(bytes)
    try{
      expect(db.exec('select group_key,key_type,n_source,source_m2,area_m2,overlap_m2 from layer_1 order by fid')[0].values).toEqual(values)
      expect(db.exec('select srs_id from gpkg_geometry_columns')[0].values).toEqual([[5186]])
    }finally{db.close()}
    if(process.env.CHECK_QGIS==='1')await writeFile('build/p21-'+name+'.gpkg',bytes)
  }
  if(process.env.CHECK_QGIS==='1')await writeFile('build/p21-input.geojson',land.buffer)
  await button(page,'디졸브 결과 삭제').click()
  await expect(result).toHaveCount(0)
  expect(issues).toEqual([])
})

test('선택한 면만 합치고 선택·입력·도구 변경 시 결과를 지운다',async({page})=>{
  await start(page,[land,file('다른 면',['공원'])])
  await field(page).selectOption({label:'지목'})
  await page.getByLabel('A 범위').selectOption('selected')
  await expect(button(page,'디졸브 계산')).toBeDisabled()
  await button(page,'A 속성표 열기').click()
  for(const i of [1,2])await page.getByLabel(i+'행 선택').check()
  await button(page,'속성표 닫기').click()
  await calculate(page)
  await expect(answer(page)).toContainText('1건 · 150 m²')
  await button(page,'A 속성표 열기').click()
  await page.getByLabel('1행 선택').uncheck()
  await button(page,'속성표 닫기').click()
  await expect(answer(page)).toHaveCount(0)
  await calculate(page)
  await expect(answer(page)).toContainText('1건 · 100 m²')
  await page.getByLabel('A 입력 레이어').selectOption('1')
  await expect(answer(page)).toHaveCount(0)
  await expect(field(page).locator('option:checked')).toHaveText('전체를 한 그룹으로')
  await page.getByLabel('A 범위').selectOption('all')
  await calculate(page)
  await expect(answer(page)).toContainText('1건 · 100 m²')
  await button(page,'잘라내기').click()
  await expect(answer(page)).toHaveCount(0)
  await expect(page.getByLabel('B 입력 레이어')).toBeVisible()
})

test('이름이 null인 열을 전체 합치기와 구별하고 기준 열을 닫았다 열어도 유지한다',async({page})=>{
  const data=file('검사',['대','전'])
  data.buffer=Buffer.from(data.buffer.toString().replaceAll('"지목":','"null":'))
  await start(page,[data])
  await field(page).selectOption({label:'null'})
  await button(page,'디졸브').click()
  await button(page,'디졸브').click()
  await expect(field(page).locator('option:checked')).toHaveText('null')
  await calculate(page)
  await expect(answer(page)).toContainText('2건 · 200 m²')
})

test('그룹 목록을 나누고 긴 값이나 태그를 좁은 화면에서도 텍스트로 표시한다',async({page})=>{
  const label='<img src=x onerror=alert(1)>'
  const groups=[label,'한글'.repeat(100),...Array.from({length:9},(_,i)=>'공원'+i)]
  await start(page,[file('공간',groups)])
  await field(page).selectOption({label:'지목'})
  await calculate(page)
  await expect(answer(page)).toContainText('11건 · 1,100 m²')
  await expect(answer(page)).toContainText(label)
  await expect(answer(page).locator('img')).toHaveCount(0)
  for(const width of [320,390,760,1270]){
    await page.setViewportSize({width,height:740})
    if(!await page.locator('.side').isVisible())await button(page,'작업 패널 열기 또는 닫기').click()
    expect(await page.locator('.cross').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2)
  }
  await button(page,'다음 그룹 목록').click()
  await expect(answer(page)).toContainText('공원8')
  await button(page,'이전 그룹 목록').click()
  await expect(answer(page)).toContainText(label)
})

import {test,expect,type Page} from '@playwright/test'
import {readFile,writeFile} from 'node:fs/promises'
import init from 'sql.js'

const square=(x:number,w=10,y=0)=>[[x,y],[x+w,y],[x+w,y+w],[x,y+w],[x,y]].map(([a,b])=>[200000+a,600000+b])
const geometries=[[[square(0)]],[[square(5)]],[[square(50,20),square(55,10,5).reverse()]],[[square(110)],[square(140)]]]
const data=Buffer.from(JSON.stringify({
  type:'FeatureCollection',crs:{type:'name',properties:{name:'EPSG:5186'}},
  features:geometries.map((coordinates,i)=>({type:'Feature',properties:{id:i+1,비공개:'저장하지않음'},
    geometry:{type:'MultiPolygon',coordinates}}))
}))
const btn=(page:Page,name:string)=>page.getByRole('button',{name,exact:true})
const result=(page:Page,name:string)=>page.getByRole('region',{name:name+' 결과',exact:true})
const distance=(page:Page)=>page.getByLabel('버퍼 거리(m)',{exact:true})
async function start(page:Page,count=1){
  await page.goto('./#snap')
  await btn(page,'예제').click()
  await expect(page.locator('.map')).toHaveAttribute('data-ready','true')
  await page.getByLabel('경계 파일').setInputFiles(Array.from({length:count},(_,i)=>({
    name:'구역'+i+'.geojson',mimeType:'application/json',buffer:data
  })))
  await expect(page.getByLabel('레이어 수')).toHaveText(count+' / 8')
  await btn(page,'버퍼').click({timeout:4500})
}

test('버퍼와 바깥 띠를 합친 경우와 개별로 계산하고 저장한 네 파일의 면적과 속성을 대조한다',async({page})=>{
  test.setTimeout(75000)
  const issues:string[]=[]
  page.on('pageerror',e=>issues.push(e.name))
  await start(page)
  page.on('request',r=>{
    if(r.method()!=='GET'||r.url().includes(encodeURIComponent('저장하지않음'))||
      (['fetch','xhr','ping','websocket'].includes(r.resourceType())&&!new URL(r.url()).pathname.endsWith('.wasm')))issues.push(r.resourceType())
  })
  await expect(distance(page)).toHaveValue('50')
  await distance(page).fill('2')
  const SQL=await init()
  for(const merge of [true,false]){
    if(!merge){
      await btn(page,'필지별').click()
      await expect(result(page,'버퍼')).toHaveCount(0)
    }
    await btn(page,'버퍼 계산').click()
    await expect(page.locator('.cross')).toContainText(merge?'원본 650 m²':'원본 700 m²')
    await expect(btn(page,'버퍼 결과 표시')).toHaveAttribute('aria-pressed','false')
    await expect(btn(page,'바깥 띠 결과 표시')).toHaveAttribute('aria-pressed','true')
    await btn(page,'버퍼 결과 확대').click()
    await expect(btn(page,'버퍼 결과 표시')).toHaveAttribute('aria-pressed','true')
    const areas:number[][]=[]
    for(const [title,zone] of [['버퍼','buffer'],['바깥 띠','ring']]){
      await expect(result(page,title)).toContainText(merge?'1건':'4건')
      const [download]=await Promise.all([page.waitForEvent('download'),btn(page,title+' 결과 GeoPackage').click()])
      expect(download.suggestedFilename()).toBe(title+'.gpkg')
      const bytes=await readFile(await download.path())
      expect(bytes.includes('저장하지않음')).toBe(false)
      const db=new SQL.Database(bytes)
      try{
        expect(db.exec('select srs_id from gpkg_geometry_columns')[0].values).toEqual([[5186]])
        const rows=db.exec('select row_a,n_source,source_m2,distance_m,segments,zone,area_m2 from layer_1 order by fid')[0].values
        const originals=merge?[650]:[100,100,300,200]
        expect(rows.map(r=>r.slice(0,6))).toEqual(originals.map((v,i)=>[merge?null:i+1,merge?4:1,v,2,12,zone]))
        areas.push(rows.map(r=>Number(r[6])))
      }finally{db.close()}
      if(process.env.CHECK_QGIS==='1')await writeFile('build/p22-'+(merge?'merged-':'each-')+zone+'.gpkg',bytes)
    }
    areas[0].forEach((v,i)=>expect(v-areas[1][i]).toBeCloseTo(merge?650:[100,100,300,200][i],6))
  }
  if(process.env.CHECK_QGIS==='1')await writeFile('build/p22-input.geojson',data)
  expect(issues).toEqual([])
})

test('거리·선택이 바뀌면 이전 버퍼를 버리고 빈 선택이나 잘못된 거리로 계산하지 않는다',async({page})=>{
  await start(page)
  const calculate=btn(page,'버퍼 계산')
  for(const value of ['','-1','0','0.05','50001']){
    await distance(page).fill(value)
    await expect(calculate).toBeDisabled()
  }
  await btn(page,'100 m').click()
  await expect(distance(page)).toHaveValue('100')
  await page.getByLabel('A 범위').selectOption('selected')
  await expect(calculate).toBeDisabled()
  await btn(page,'A 속성표 열기').click()
  await page.getByLabel('3행 선택').check()
  await btn(page,'속성표 닫기').click()
  await calculate.click()
  await expect(page.locator('.cross')).toContainText('원본 300 m²')
  await distance(page).fill('1.5')
  await expect(result(page,'바깥 띠')).toHaveCount(0)
  await calculate.click()
  await expect(result(page,'버퍼')).toBeVisible()
  await btn(page,'A 속성표 열기').click()
  await page.getByLabel('3행 선택').uncheck()
  await btn(page,'속성표 닫기').click()
  await expect(result(page,'버퍼')).toHaveCount(0)
  await expect(calculate).toBeDisabled()
})

test('입력 8개와 좁은 화면에서도 두 결과를 따로 다루고 도구를 바꾸면 지운다',async({page})=>{
  await start(page,8)
  await page.getByLabel('A 입력 레이어').selectOption('7')
  await btn(page,'버퍼 계산').click()
  await expect(result(page,'버퍼')).toBeVisible()
  await expect(page.getByLabel('레이어 수')).toHaveText('8 / 8')
  await page.getByLabel('바깥 띠 결과 투명도').fill('35')
  await expect(page.getByLabel('버퍼 결과 투명도')).toHaveValue('0')
  for(const width of [320,390,760,1270]){
    await page.setViewportSize({width,height:740})
    if(!await page.locator('.side').isVisible())await btn(page,'작업 패널 열기 또는 닫기').click()
    expect(await page.locator('.cross').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2)
  }
  await btn(page,'버퍼 결과 삭제').click()
  await expect(result(page,'버퍼')).toHaveCount(0)
  await expect(result(page,'바깥 띠')).toBeVisible()
  await btn(page,'디졸브').click()
  await expect(result(page,'바깥 띠')).toHaveCount(0)
  await expect(page.getByLabel('디졸브 기준 열')).toBeVisible()
})

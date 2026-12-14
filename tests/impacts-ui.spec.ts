import {test,expect,type Page} from '@playwright/test'
import {readFile,writeFile} from 'node:fs/promises'
import init from 'sql.js'

const rect=(x:number,w:number,y=2,h=4)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]].map(([a,b])=>[200000+a,600000+b])
function file(name:string,rows:(number[][][]|null)[]){
  return {name:name+'.geojson',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({
    type:'FeatureCollection',crs:{type:'name',properties:{name:'EPSG:5186'}},
    features:rows.map((rings,i)=>({type:'Feature',properties:{행:i+1,비공개:'원본값제외'},
      geometry:rings?{type:'MultiPolygon',coordinates:rings.map(r=>[r])}:null}))
  }))}
}
const a=file('사업',[[rect(0,10,0,10)],[rect(8,10,0,10)]])
const b=file('토지',[null,[rect(-2,2)],[rect(-3,2)],[rect(1,3)],[rect(6,6)],[rect(20,2)],[rect(18,4)],[rect(30,1)],[rect(-2,1),rect(30,1)]])
const btn=(p:Page,name:string)=>p.getByRole('button',{name,exact:true})
const layer=(p:Page,name:string)=>p.getByRole('region',{name:name+' 결과',exact:true})
const find=(p:Page)=>btn(p,'영향권 필지 찾기')
async function upload(p:Page,files=[a,b]){
  await p.goto('./#snap')
  await btn(p,'예제').click()
  await expect(p.locator('.map')).toHaveAttribute('data-ready','true')
  await p.getByLabel('경계 파일').setInputFiles(files)
  await expect(p.getByLabel('레이어 수')).toHaveText(files.length+' / 8')
}

async function start(p:Page,files=[a,b]){
  await upload(p,files)
  await btn(p,'버퍼').click()
  await p.getByLabel('버퍼 거리(m)').fill('2')
  await btn(p,'버퍼 계산').click()
  await expect(layer(p,'바깥 띠')).toBeVisible()
}
test('계산한 영향권을 재사용하고 원본 속성 없이 분류별 필지 전체를 저장한다',async({page})=>{
  test.setTimeout(70000)
  const issues:string[]=[]
  page.on('pageerror',e=>issues.push(e.name))
  await start(page)
  await expect(find(page)).toBeVisible({timeout:4000})
  await expect(page.getByLabel('대상 입력 레이어').locator('option')).toHaveCount(1)
  page.on('request',r=>{
    if(r.method()!=='GET'||r.url().includes(encodeURIComponent('원본값제외'))||
      (['xhr','fetch','websocket','ping'].includes(r.resourceType())&&!new URL(r.url()).pathname.endsWith('.wasm')))issues.push(r.resourceType())
  })
  const SQL=await init()
  for(const zone of ['ring','buffer']){
    if(zone==='buffer'){
      await btn(page,'버퍼 영역').click()
      await expect(layer(page,'부분 포함')).toHaveCount(0)
      await expect(layer(page,'버퍼')).toBeVisible()
    }
    await find(page).click()
    await expect(page.locator('.cross')).toContainText(zone==='buffer'?'교차 면적 합계 60 m²':'교차 면적 합계 24 m²')
    await expect(layer(page,'부분 포함')).toContainText('50%')
    await expect(layer(page,'부분 포함')).toContainText('필지 전체 32 m²')
    await expect(layer(page,'부분 포함')).toContainText('교차 면적 16 m²')
    await btn(page,'3행 필지 확대').click()
    await expect(btn(page,'3행 필지 확대')).toHaveAttribute('aria-pressed','true')
    await btn(page,'2행 필지 확대').click()
    await expect(btn(page,'3행 필지 확대')).toHaveAttribute('aria-pressed','false')
    for(const [kind,title] of [['covered','완전 포함'],['partial','부분 포함']]){
      const [download]=await Promise.all([page.waitForEvent('download'),btn(page,title+' 결과 GeoPackage').click()])
      expect(download.suggestedFilename()).toBe(title+'.gpkg')
      const bytes=await readFile(await download.path())
      expect(bytes.includes('원본값제외')).toBe(false)
      const db=new SQL.Database(bytes)
      try{
        const rows=kind==='partial'?[[3,8,4,50],[7,16,8,50],[9,8,4,50]]:
          zone==='buffer'?[[2,8,8,100],[4,12,12,100],[5,24,24,100]]:[[2,8,8,100]]
        expect(db.exec('select row_b,area_m2,overlap_m2,ratio_pct,zone,coverage,distance_m from layer_1 order by fid')[0].values)
          .toEqual(rows.map(r=>[...r,zone,kind,2]))
      }finally{db.close()}
      if(process.env.CHECK_QGIS==='1')await writeFile('build/p23-'+zone+'-'+kind+'.gpkg',bytes)
    }
  }
  if(process.env.CHECK_QGIS==='1')for(const [key,input] of [['a',a],['b',b]] as const)
    await writeFile('build/p23-'+key+'.geojson',input.buffer)
  expect(issues).toEqual([])
})

test('버퍼 계산 후 필지를 추가하고 선택 변경·점선 접촉·거리 변경을 구분한다',async({page})=>{
  await start(page,[a])
  await page.getByLabel('경계 파일').setInputFiles(b)
  await expect(find(page)).toBeEnabled({timeout:4000})
  await page.getByLabel('대상 범위').selectOption('selected')
  await expect(find(page)).toBeDisabled()
  await btn(page,'대상 속성표 열기').click()
  await page.getByLabel('6행 선택').check()
  await btn(page,'속성표 닫기').click()
  await find(page).click()
  await expect(page.locator('.cross')).toContainText('면적으로 겹치는 필지가 없습니다')
  await btn(page,'대상 속성표 열기').click()
  await page.getByLabel('3행 선택').check()
  await btn(page,'속성표 닫기').click()
  await find(page).click()
  await expect(layer(page,'부분 포함')).toContainText('1건')
  await expect(layer(page,'완전 포함')).toHaveCount(0)
  await btn(page,'대상 속성표 열기').click()
  await page.getByLabel('3행 선택').uncheck()
  await btn(page,'속성표 닫기').click()
  await expect(layer(page,'부분 포함')).toHaveCount(0)
  await expect(layer(page,'바깥 띠')).toBeVisible()
  await page.getByLabel('버퍼 거리(m)').fill('11')
  await expect(find(page)).toHaveCount(0)
  await expect(layer(page,'바깥 띠')).toHaveCount(0)
})

test('여덟 레이어와 좁은 화면에서 페이지 이동, 대상 교체와 기준 삭제를 처리한다',async({page})=>{
  const extra=Array.from({length:6},(_,i)=>file('추가'+i,Array.from({length:13},()=>[rect(-2,2)])))
  await start(page,[a,b,...extra])
  await expect(find(page)).toBeEnabled({timeout:4000})
  await page.getByLabel('대상 입력 레이어').selectOption('7')
  await find(page).click()
  await expect(layer(page,'완전 포함')).toContainText('13건')
  for(const width of [320,390,760,1270]){
    await page.setViewportSize({width,height:740})
    if(!await page.locator('.side').isVisible())await btn(page,'작업 패널 열기 또는 닫기').click()
    expect(await page.locator('.cross').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2)
  }
  await btn(page,'다음 필지 목록').click()
  await expect(btn(page,'13행 필지 확대')).toBeVisible()
  await page.getByLabel('최소 교차 면적(㎡)').fill('8')
  await expect(btn(page,'1행 필지 확대')).toBeVisible()
  await expect(btn(page,'13행 필지 확대')).toHaveCount(0)
  await page.getByLabel('대상 입력 레이어').selectOption('1')
  await expect(layer(page,'완전 포함')).toHaveCount(0)
  await find(page).click()
  await expect(layer(page,'부분 포함')).toBeVisible()
  await btn(page,'바깥 띠 결과 삭제').click()
  await expect(layer(page,'부분 포함')).toHaveCount(0)
  await expect(layer(page,'버퍼')).toBeVisible()
  await expect(page.getByLabel('레이어 수')).toHaveText('8 / 8')
})

test('면적과 비율을 함께 적용하면 지도에 남은 필지와 엑셀·GeoPackage의 원본 행이 일치한다',async({page})=>{
  test.setTimeout(60000)
  const issues:string[]=[]
  page.on('pageerror',e=>issues.push(e.name))
  await start(page)
  await btn(page,'버퍼 영역').click()
  await find(page).click()
  const area=page.getByLabel('최소 교차 면적(㎡)'),ratio=page.getByLabel('최소 교차 비율(%)')
  const excel=btn(page,'선별 필지 엑셀 저장')
  await expect(excel).toBeEnabled({timeout:4500})
  page.on('request',r=>{
    if(r.method()!=='GET'||r.url().includes(encodeURIComponent('원본값제외'))||
      (['xhr','fetch','websocket','ping'].includes(r.resourceType())&&!new URL(r.url()).pathname.endsWith('.wasm')))issues.push(r.resourceType())
  })
  await btn(page,'3행 필지 확대').click()
  await area.fill('8')
  await ratio.fill('50')
  const panel=page.getByRole('region',{name:'영향권 필지'})
  await expect(panel).toContainText('선별 4 / 6건')
  await expect(panel).toContainText('교차 면적 합계 52 m²')
  await expect(btn(page,'3행 필지 확대')).toHaveCount(0)
  const seven=btn(page,'7행 필지 확대')
  await expect(seven).toHaveAttribute('aria-pressed','false')
  await seven.click()
  await expect(seven).toHaveAttribute('aria-pressed','true')
  await expect(layer(page,'부분 포함')).toContainText('필지 전체 16 m²')
  const [gpkg]=await Promise.all([page.waitForEvent('download'),btn(page,'부분 포함 결과 GeoPackage').click()])
  const geo=await readFile(await gpkg.path())
  const SQL=await init(),db=new SQL.Database(geo)
  try{expect(db.exec('select fid,row_b,area_m2,overlap_m2,ratio_pct from layer_1')[0].values).toEqual([[1,7,16,8,50]])}
  finally{db.close()}
  await btn(page,'부분 포함 결과 표시').click()
  const [download]=await Promise.all([page.waitForEvent('download'),excel.click()])
  expect(download.suggestedFilename()).toBe('영향권-필지.xlsx')
  const bytes=await readFile(await download.path())
  const {unzipSync,strFromU8}=await import('fflate')
  const book=unzipSync(bytes)
  const sheet=strFromU8(book['xl/worksheets/sheet1.xml'])
  expect(Array.from(sheet.matchAll(/<c r="A\d+"[^>]*><v>(\d+)<\/v>/g),m=>Number(m[1]))).toEqual([2,4,5,7])
  expect(sheet).not.toMatch(/원본값제외|비공개|사업|토지|<f[ >]/)
  if(process.env.CHECK_QGIS==='1'){
    await writeFile('build/p24-impact.xlsx',bytes)
    await writeFile('build/p24-selected.gpkg',geo)
  }
  await area.fill('12')
  await ratio.fill('100')
  await expect(panel).toContainText('선별 2 / 6건')
  await expect(layer(page,'부분 포함')).toHaveCount(0)
  await btn(page,'하나 이상').click()
  await expect(panel).toContainText('선별 3 / 6건')
  await ratio.fill('')
  await expect(panel).toContainText('선별 2 / 6건')
  await area.fill('24.0001')
  await expect(panel).toContainText('선별 0 / 6건')
  await expect(excel).toBeDisabled()
  await expect(layer(page,'완전 포함')).toHaveCount(0)
  await ratio.fill('101')
  await expect(panel).toContainText('0~100')
  await expect(excel).toBeDisabled()
  await area.fill('-1')
  await expect(panel).toContainText('0 이상')
  await btn(page,'조건 초기화').click()
  await expect(panel).toContainText('선별 6 / 6건')
  await expect(btn(page,'부분 포함 결과 표시')).toHaveAttribute('aria-pressed','false')
  await btn(page,'부분 포함 결과 삭제').click()
  await area.fill('20')
  await btn(page,'조건 초기화').click()
  await expect(panel).toContainText('선별 3 / 3건')
  await expect(panel).toContainText('교차 면적 합계 44 m²')
  await expect(layer(page,'부분 포함')).toHaveCount(0)
  await btn(page,'바깥 띠 영역').click()
  await expect(excel).toHaveCount(0)
  await find(page).click()
  await expect(area).toHaveValue('')
  expect(issues).toEqual([])
})

test('거리 구간별 합계와 중복 제거, 지도 강조, 엑셀과 GeoPackage의 정합성을 확인한다',async({page})=>{
  test.setTimeout(60000)
  const issues:string[]=[]
  page.on('pageerror',e=>issues.push(e.name))
  await upload(page)
  await btn(page,'거리 구간별 필지 통계').click({timeout:5000})
  const distances=page.getByLabel('구간 끝 거리(m)')
  const calculate=btn(page,'거리 구간 계산')
  const result=layer(page,'거리 구간')
  const excel=btn(page,'구간 비교 엑셀 저장')
  await expect(distances).toHaveValue('50, 100, 200')
  for(const invalid of ['1','4,2','0,50','3,3','10,20,30,40,50,60']){
    await distances.fill(invalid)
    await expect(calculate).toBeDisabled()
  }
  page.on('request',r=>{
    if(r.method()!=='GET'||r.url().includes(encodeURIComponent('원본값제외'))||
      (['xhr','fetch','websocket','ping'].includes(r.resourceType())&&!new URL(r.url()).pathname.endsWith('.wasm')))issues.push(r.resourceType())
  })
  await distances.fill('2, 4, 8')
  await calculate.click()
  await expect(result).toContainText('고유 필지 5건')
  await expect(result).toContainText('여러 구간 2건')
  await expect(result).toContainText('교차 면적 합계 44 m²')
  const table=page.getByRole('table',{name:'거리 구간별 통계'})
  await expect(table.locator('tbody tr')).toHaveCount(3)
  await expect(table.locator('tbody tr').nth(0).locator('td')).toHaveText(['4','24'])
  await expect(table.locator('tbody tr').nth(1).locator('td')).toHaveText(['3','20'])
  await expect(table.locator('tbody tr').nth(2).locator('td')).toHaveText(['0','0'])
  await btn(page,'거리 구간 결과 표시').click()
  await btn(page,'2~4 m 구간 확대').click()
  await expect(btn(page,'거리 구간 결과 표시')).toHaveAttribute('aria-pressed','true')
  await expect(btn(page,'2~4 m 구간 확대')).toHaveAttribute('aria-pressed','true')
  for(const [button,name,filename] of [[excel,'거리-구간-비교.xlsx','p25-bands.xlsx'],
    [btn(page,'거리 구간 결과 GeoPackage'),'거리 구간.gpkg','p25-bands.gpkg']] as const){
    const [d]=await Promise.all([page.waitForEvent('download'),button.click()])
    expect(d.suggestedFilename()).toBe(name)
    const bytes=await readFile(await d.path())
    if(name.endsWith('.xlsx')){
      const {unzipSync,strFromU8}=await import('fflate')
      const book=unzipSync(bytes)
      const xml=strFromU8(book['xl/worksheets/sheet2.xml'])
      expect(Array.from(xml.matchAll(/<c r="A\d+"[^>]*><v>(\d+)<\/v>/g),m=>Number(m[1]))).toEqual([2,3,6,7,9])
      for(const data of Object.values(book))expect(strFromU8(data)).not.toMatch(/비공개|원본값제외|geojson|<f[ >]/)
    }else{
      expect(bytes.includes('원본값제외')).toBe(false)
      const SQL=await init(),db=new SQL.Database(bytes)
      try{expect(db.exec('select from_m,to_m,parcels,overlap_m2 from layer_1 order by fid')[0].values)
        .toEqual([[0,2,4,24],[2,4,3,20],[4,8,0,0]])}finally{db.close()}
    }
    if(process.env.CHECK_QGIS==='1')await writeFile('build/'+filename,bytes)
  }
  for(const width of [320,390,760,1270]){
    await page.setViewportSize({width,height:740})
    if(!await page.locator('.side').isVisible())await btn(page,'작업 패널 열기 또는 닫기').click()
    expect(await page.locator('.cross').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2)
  }
  await distances.fill('1,2')
  await expect(result).toHaveCount(0)
  await expect(excel).toHaveCount(0)
  expect(issues).toEqual([])
})

test('거리 구간은 선택한 필지만 집계하고 선택을 변경하면 이전 저장을 막는다',async({page})=>{
  await upload(page)
  await btn(page,'거리 구간별 필지 통계').click({timeout:5000})
  await page.getByLabel('B 범위').selectOption('selected')
  const calculate=btn(page,'거리 구간 계산')
  await expect(calculate).toBeDisabled()
  await btn(page,'B 속성표 열기').click()
  await page.getByLabel('4행 선택').check()
  await btn(page,'속성표 닫기').click()
  await calculate.click()
  await expect(layer(page,'거리 구간')).toContainText('고유 필지 0건')
  await expect(btn(page,'구간 비교 엑셀 저장')).toBeDisabled()
  await btn(page,'B 속성표 열기').click()
  await page.getByLabel('2행 선택').check()
  await btn(page,'속성표 닫기').click()
  await expect(layer(page,'거리 구간')).toHaveCount(0)
  await calculate.click()
  await expect(layer(page,'거리 구간')).toContainText('고유 필지 1건')
  await btn(page,'거리 구간 결과 삭제').click()
  await expect(btn(page,'구간 비교 엑셀 저장')).toHaveCount(0)
})

test('거리 구간 결과에서 선택한 속성만 집계하고 수식처럼 보이는 값도 문자로 저장한다',async({page})=>{
  test.setTimeout(70000)
  const data=JSON.parse(b.buffer.toString())
  const values=[null,'대','대','결과밖','결과밖','=2+2',' ',null,null]
  data.features.forEach((f:{properties:Record<string,unknown>},i:number)=>f.properties.지목=values[i])
  const input={...b,buffer:Buffer.from(JSON.stringify(data))}
  await upload(page,[a,input])
  await btn(page,'거리 구간별 필지 통계').click()
  await page.getByLabel('구간 끝 거리(m)').fill('2,4,8')
  await btn(page,'거리 구간 계산').click()
  const field=page.getByLabel('속성별 집계 기준 열')
  await expect(field).toBeVisible({timeout:6000})
  const table=page.getByRole('table',{name:'필지 속성별 통계'})
  await expect(table).toHaveCount(0)
  const issues:string[]=[]
  page.on('pageerror',e=>issues.push(e.name))
  page.on('request',r=>{
    if(r.method()!=='GET'||r.url().includes(encodeURIComponent('원본값제외'))||
      (['xhr','fetch','websocket','ping'].includes(r.resourceType())&&!new URL(r.url()).pathname.endsWith('.wasm')))issues.push(r.resourceType())
  })
  await field.selectOption({label:'지목'})
  await expect(table.locator('tbody tr')).toHaveCount(3)
  await expect(table.locator('tbody tr').first()).toContainText('빈 값')
  await expect(table.locator('tbody tr').first().locator('td')).toHaveText(['2','20'])
  await expect(table.locator('tfoot td')).toHaveText(['5','44'])
  const scope=page.getByLabel('속성 통계의 거리 구간')
  await scope.selectOption({label:'2~4 m'})
  await expect(table.locator('tfoot td')).toHaveText(['3','20'])
  await scope.selectOption({label:'4~8 m'})
  await expect(table.locator('tfoot td')).toHaveText(['0','0'])
  await scope.selectOption({label:'전체 구간'})
  await page.setViewportSize({width:320,height:740})
  if(!await page.locator('.side').isVisible())await btn(page,'작업 패널 열기 또는 닫기').click()
  expect(await page.locator('.cross').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2)
  const [d]=await Promise.all([page.waitForEvent('download'),btn(page,'구간 비교 엑셀 저장').click()])
  const bytes=await readFile(await d.path())
  const {unzipSync,strFromU8}=await import('fflate')
  const book=unzipSync(bytes)
  expect(strFromU8(book['xl/worksheets/sheet4.xml'])).toContain('=2+2')
  for(const sheet of Object.values(book))expect(strFromU8(sheet)).not.toMatch(/<f[ >]|비공개|원본값제외|결과밖|TargetMode="External"/)
  if(process.env.CHECK_QGIS==='1'){
    await writeFile('build/p26-groups.xlsx',bytes)
    await writeFile('build/p26-target.geojson',input.buffer)
  }
  await field.selectOption({label:'행'})
  await expect(table.locator('tbody tr')).toHaveCount(5)
  await expect(table).not.toContainText('빈 값')
  await field.selectOption({label:'선택 안 함'})
  await expect(table).toHaveCount(0)
  expect(issues).toEqual([])
})

test('속성 그룹이 많아도 페이지와 합계를 구분하며 열 변경 때 목록을 초기화한다',async({page})=>{
  const input=file('그룹',Array.from({length:14},()=>[rect(-2,2)]))
  await upload(page,[a,input])
  await btn(page,'거리 구간별 필지 통계').click()
  await btn(page,'거리 구간 계산').click()
  const field=page.getByLabel('속성별 집계 기준 열')
  await field.selectOption({label:'행'})
  const table=page.getByRole('table',{name:'필지 속성별 통계'})
  await expect(table.locator('tbody tr')).toHaveCount(10)
  await expect(table.locator('tfoot td')).toHaveText(['14','112'])
  await btn(page,'다음 속성 그룹').click()
  await expect(table.locator('tbody tr')).toHaveCount(4)
  await field.selectOption({label:'비공개'})
  await expect(table.locator('tbody tr')).toHaveCount(1)
  await expect(table.locator('tbody td')).toHaveText(['14','112'])
  await page.getByLabel('구간 끝 거리(m)').fill('2,5')
  await expect(table).toHaveCount(0)
  await expect(field).toHaveCount(0)
})

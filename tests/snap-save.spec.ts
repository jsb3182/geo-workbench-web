import {test,expect,type Page} from '@playwright/test'
import init from 'sql.js'
import {unzipSync} from 'fflate'
import {readFile} from 'node:fs/promises'
import {inspect} from '../src/features/snap/snapEngine'
import type {Layer,Surface} from '../src/features/snap/snap'

const face=(x:number):Surface=>({type:'Polygon',coordinates:[[[x,600000],[x,600010],[x+10,600010],[x+10,600000],[x,600000]]]})
const files=['기준','대상'].map((label,i)=>({name:label+'.geojson',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({
  type:'FeatureCollection',crs:{type:'name',properties:{name:'EPSG:5186'}},
  features:[{type:'Feature',geometry:null,id:'빈 행',properties:{구분:'경계 없음'}},
    {type:'Feature',id:'9007199254740993',properties:{구분:label,금액:17,메모:'=1+1'},geometry:face(200000+i*10.03)}]
}))}))
async function download(page:Page,label:string){
  const [d]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:label,exact:true}).click()])
  return readFile(await d.path())
}
const picker=(page:Page)=>page.getByLabel('경계 파일')
async function enter(page:Page){
  await page.goto('./')
  await page.getByRole('button',{name:'스냅 검수',exact:true}).click()
  await picker(page).setInputFiles(files)
  await expect(page.getByText('2 / 8',{exact:true})).toBeVisible()
  await page.getByRole('combobox',{name:'기준 레이어',exact:true}).selectOption({label:'1 · 기준.geojson'})
  await page.getByRole('button',{name:'검사 시작'}).click()
  await expect(page.locator('.issue').first()).toContainText('대상.geojson ID 9007199254740993')
}
test('서로 다른 두 레이어의 동일 ID·한글 속성·빈 도형을 원좌표로 왕복한다',async({page})=>{
  await enter(page)
  if(process.env.QGIS_ROUNDTRIP)await page.screenshot({path:'build/phase8-screen.png'})
  const bytes=await download(page,'GeoPackage 저장')
  if(process.env.QGIS_ROUNDTRIP)await import('node:fs/promises').then(fs=>fs.writeFile('build/original.gpkg',bytes))
  const db=new (await init()).Database(bytes)
  try{
    expect(db.exec('select count(*) from gpkg_contents where srs_id=5186')[0].values[0][0]).toBe(2)
    for(const [i,name] of ['기준','대상'].entries()){
      const rows=db.exec('select gw_id,구분,금액,geom from layer_'+(i+1)+' order by fid')[0].values
      expect(rows[0]).toEqual(['빈 행','경계 없음',null,null])
      expect(rows[1].slice(0,3)).toEqual(['9007199254740993',name,17])
      expect(Buffer.from(rows[1][3] as Uint8Array).readDoubleLE(21)).toBe(200000+i*10.03)
    }
  }finally{db.close()}
  await page.getByRole('button',{name:'전체 삭제',exact:true}).click()
  await picker(page).setInputFiles({name:'복원.gpkg',mimeType:'application/octet-stream',buffer:bytes})
  await expect(page.getByText('2 / 8',{exact:true})).toBeVisible()
  await page.getByRole('button',{name:'검사 시작'}).click()
  await expect(page.locator('.issue').first()).toContainText('0.030 m')
})
test('허용오차 바로 아래·경계·바로 위와 기준 순서',()=>{
  for(const [gap,changed] of [[0.029999,true],[0.03,true],[0.030001,false]] as const){
    const layers:Layer[]=[200000,200010+gap].map(x=>({name:String(x),source:{size:0},crs:'5186',faces:[face(x)]}))
    for(const order of [layers,[...layers].reverse()]){
      const result=inspect(order,'between',false,()=>{},100,0.03,order.indexOf(layers[0]))
      expect(result.report.findings[0].b.layer).toBe(order.indexOf(layers[0]))
      expect(result.report.findings.some(f=>f.type==='정점 불일치')).toBe(changed)
    }
  }
})
test('선택 보정·취소·재검사·보고서는 방문자 기기 안에서 끝난다',async({page})=>{
  const leaked:string[]=[]
  page.on('request',r=>{if(r.method()!=='GET'||r.url().includes('9007199254740993'))leaked.push(r.method())})
  await enter(page)
  await page.getByLabel('검토 사유').fill('=검토')
  await page.getByRole('button',{name:'보류',exact:true}).click()
  await page.getByRole('button',{name:'이 경계 보정',exact:true}).click()
  await expect(page.getByText('발견된 오류가 없습니다.')).toBeVisible()
  await page.getByRole('button',{name:'실행 취소'}).click()
  await expect(page.locator('.issue').first()).toContainText('0.030 m')
  await page.getByRole('button',{name:'이 경계 보정',exact:true}).click()
  await expect(page.getByText('발견된 오류가 없습니다.')).toBeVisible()
  const bytes=await download(page,'GeoPackage 저장')
  const shp=await download(page,'SHP 압축 저장')
  const csv=await download(page,'CSV 보고서')
  const xlsx=await download(page,'Excel 보고서')
  expect(csv.toString()).toContain('보정')
  expect(csv.toString()).not.toContain(',"=검토"')
  expect(unzipSync(xlsx)['xl/worksheets/sheet1.xml']).toBeTruthy()
  expect(unzipSync(shp)['layer_1.dbf']).toBeTruthy()
  if(process.env.QGIS_ROUNDTRIP){
    const fs=await import('node:fs/promises')
    for(const [k,b] of Object.entries({'edited.gpkg':bytes,'edited.zip':shp,'report.xlsx':xlsx}))await fs.writeFile('build/'+k,b)
  }
  await page.getByRole('button',{name:'전체 삭제',exact:true}).click()
  await picker(page).setInputFiles({name:'보정.zip',mimeType:'application/zip',buffer:shp})
  await expect(page.getByText('2 / 8',{exact:true})).toBeVisible()
  await page.getByRole('button',{name:'검사 시작'}).click()
  await expect(page.getByText('발견된 오류가 없습니다.')).toBeVisible()
  expect(leaked).toEqual([])
})
test('같은 면에 두 경계 보정을 누적하고 마지막 적용만 취소한다',async({page})=>{
  await page.goto('./')
  await page.getByRole('button',{name:'스냅 검수',exact:true}).click()
  const input=(name:string,xx:number[])=>({name:name+'.geojson',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({
    type:'FeatureCollection',crs:{properties:{name:'EPSG:5186'}},
    features:xx.map(x=>({type:'Feature',geometry:face(x),properties:{}}))
  }))})
  await picker(page).setInputFiles([input('고정',[199989.97,200010.03]),input('중앙',[200000])])
  await page.getByRole('combobox',{name:'기준 레이어',exact:true}).selectOption('0')
  await page.getByRole('button',{name:'검사 시작'}).click()
  const apply=page.getByRole('button',{name:'이 경계 보정'})
  await apply.click()
  await expect(page.getByText('100.30 m²',{exact:true})).toBeVisible()
  await apply.click()
  await expect(page.getByText('발견된 오류가 없습니다.')).toBeVisible()
  await page.getByRole('button',{name:'실행 취소'}).click()
  await expect(page.getByText('100.30 m²',{exact:true})).toBeVisible()
  await expect(page.getByText('처음 4건 · 현재 2건')).toBeVisible()
})

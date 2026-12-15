import {test,expect,type Page} from '@playwright/test'
import {readFile} from 'node:fs/promises'
import {excel} from '../src/features/table/tableReport'
import {readTable} from '../src/features/table/tableIO'
import init from 'sql.js'

const click=(page:Page,name:string)=>page.getByRole('button',{name,exact:true}).click()
const excelFile=(data:string[][])=>({name:'대조.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(excel(data))})
const upload=(page:Page)=>page.getByLabel('주소 파일')
async function save(page:Page,name:string){
  const [file]=await Promise.all([page.waitForEvent('download'),click(page,name)])
  return readFile(await file.path())
}
test('엑셀에서 주소 열을 찾아 예제 필지에 연결하고 미일치만 고쳐 행별 보고서와 경계를 대조한다',async({page})=>{
  await page.goto('./#batch')
  await click(page,'예제')
  const sent:string[]=[]
  page.on('request',r=>{if(r.method()!=='GET'||r.url().includes('private-marker')||r.url().includes('/req/'))sent.push(r.method())})
  const data=[['번호','주소','메모'],['01','수림동 4-1','=1+1'],['02','수림동 4-1','<b>private-marker</b>'],
    ['03','수림동 4-9',''],['04','','빈값'],['05','4-3','산지번 아님']]
  await upload(page).setInputFiles(excelFile(data))
  await expect(page.getByLabel('주소 열')).toHaveValue('주소')
  await click(page,'필지 연결')
  const summary=page.getByRole('group',{name:'처리 상태'})
  await expect(summary).toContainText('전체 5')
  await expect(summary).toContainText('성공 2')
  for(const name of ['중복 1','미일치 1','실패 1'])await expect(summary).toContainText(name)
  await click(page,'미일치 1')
  const only=await readTable('대조.xlsx',await save(page,'Excel 결과'))
  expect(only.rows.map(r=>r.values['행 번호'])).toEqual(['4'])
  await page.getByLabel('4행 수정').fill('수림동 4-2')
  await click(page,'표시한 행 다시 처리')
  await expect(summary).toContainText('성공 3')
  await click(page,'전체 5')
  const after=await readTable('결과.xlsx',await save(page,'Excel 결과'))
  expect(after.rows.map(r=>r.values['처리 상태'])).toEqual(['성공','중복','성공','실패','성공'])
  expect(after.rows[2].values).toMatchObject({주소:'수림동 4-9','조회 값':'수림동 4-2',번호:'03'})
  const csv=(await save(page,'CSV 결과')).toString('utf8')
  expect(csv).toContain("'=1+1")
  const db=new (await init()).Database(await save(page,'다운로드'))
  try{
    expect(db.exec('SELECT "행 번호",번호 FROM result ORDER BY fid')[0].values).toEqual([[2,'01'],[4,'03'],[6,'05']])
    expect(db.exec('SELECT geometry_type_name FROM gpkg_geometry_columns')[0].values[0][0]).toBe('POLYGON')
  }finally{db.close()}
  if(process.env.VISUAL_QA)await page.screenshot({path:'build/p10-join.png'})
  await page.getByLabel('주소 열').selectOption('번호')
  await expect(summary).toHaveCount(0)
  await expect(page.getByRole('button',{name:'다운로드',exact:true})).toHaveCount(0)
  expect(sent).toEqual([])
})
test('내 도면의 사용자 지정 열과 대조하고 후보가 여러 개인 면은 지도와 공간 파일에서 제외한다',async({page})=>{
  await page.goto('./#snap')
  const features=['동일','동일','고유'].map((지명,i)=>{
    const x=127+i*.02
    return {type:'Feature',properties:{지명},geometry:{type:'Polygon',coordinates:[[[x,38],[x+.01,38],[x+.01,38.01],[x,38.01],[x,38]]]}}
  })
  await page.getByLabel('경계 파일').setInputFiles({name:'학교.geojson',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({type:'FeatureCollection',features}))})
  await expect(page.getByText('1 / 8',{exact:true})).toBeVisible()
  await click(page,'지오코딩')
  await click(page,'파일 일괄')
  await upload(page).setInputFiles({name:'학교.csv',mimeType:'text/csv',buffer:Buffer.from('구역,점수\n동일,20\n고유,30')})
  await page.getByLabel('연결 레이어').selectOption({label:'학교.geojson'})
  await page.getByLabel('공간자료 열').selectOption('지명')
  await click(page,'필지 연결')
  await expect(page.getByText(/후보 필지 2개/)).toBeVisible()
  await expect(page.locator('.connection')).toContainText('1개 객체')
  await page.setViewportSize({width:320,height:800})
  expect(await page.locator('.batch').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true)
  if(process.env.VISUAL_QA)await page.screenshot({path:'build/p10-mobile.png'})
  await click(page,'스냅 검수')
  await click(page,'전체 삭제')
  await click(page,'지오코딩')
  await expect(page.getByRole('group',{name:'처리 상태'})).toHaveCount(0)
})
test('수정 대기 중인 행은 이전 경계 파일이나 보고서로 저장되지 않고 빈 필터는 비어 있다',async({page})=>{
  await page.goto('./#batch')
  await click(page,'예제')
  await upload(page).setInputFiles(excelFile([['주소','메모'],['수림동 4-2',' =2+2']]))
  await click(page,'필지 연결')
  await click(page,'실패 0')
  await expect(page.getByText('이 상태에 해당하는 행이 없습니다.')).toBeVisible()
  await click(page,'전체 1')
  await page.getByLabel('2행 수정').fill('수림동 4-3')
  await expect(page.getByRole('button',{name:'Excel 결과'})).toBeDisabled()
  await expect(page.getByRole('button',{name:'다운로드',exact:true})).toHaveCount(0)
  await click(page,'표시한 행 다시 처리')
  await page.getByLabel('파일 형식').selectOption('csv')
  const csv=(await save(page,'다운로드')).toString('utf8')
  expect(csv).toContain("' =2+2")
  expect(csv).toContain('9900010100100040003')
  expect(csv).not.toContain('9900010100100040002')
})

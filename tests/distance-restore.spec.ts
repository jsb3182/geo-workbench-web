import {test,expect,type Page} from '@playwright/test'
import {createHash} from 'node:crypto'
import {gzipSync} from 'node:zlib'
import {readFile} from 'node:fs/promises'
import readXlsxFile from 'read-excel-file/universal-single-thread'
import {setup} from './compareFixture'
import {straight} from '../src/features/chat/spatial'
import {distanceWorkbook} from '../src/features/map/distanceWorkbook'
import {readDistanceBook} from '../src/features/map/distanceReader'
import {usePlaceCompare} from '../src/features/map/placeCompare'

const place=(n:number)=>({address:'표 지점 '+n,road:'가온로 '+n,lon:127+n/100,lat:36+n/100})
const start={...place(1),address:'<출발역>'}
const direct=(n:number)=>straight([start.lon,start.lat],[place(n).lon,place(n).lat])
function workbook(coordinates=true){
  return distanceWorkbook({start,startIndex:1,coordinates,sort:'road',ascending:false,rows:[
    {place:place(12),index:3,direct:direct(12),path:{meters:20000,startGap:2,endGap:0}},
    {place:place(2),index:0,direct:direct(2),path:{meters:3200,startGap:0,endGap:0}},
    {place:place(3),index:2,direct:direct(3),reason:'미연결'}
  ]})
}

test('지도 번호순으로 출발지를 복원하고 출발지·구성 변경 시 대조 기준을 비운다',async()=>{
  const report=await readDistanceBook(workbook())
  const list=usePlaceCompare()
  list.restore(report)
  const [a,b,c]=list.rows.value
  expect(list.rows.value.map(p=>p.address)).toEqual(['표 지점 2','<출발역>','표 지점 3','표 지점 12'])
  expect(list.start.value).toBe(b)
  expect(list.end.value).toBeUndefined()
  expect(Number.isFinite(a.x)&&Number.isFinite(a.y)).toBe(true)
  expect(a.source).toBe('거리표 엑셀')
  list.assign('end',c)
  expect(list.baseline.value).toBe(report)
  list.swap()
  expect(list.baseline.value).toBeUndefined()
  list.restore(report)
  expect(list.end.value).toBeUndefined()
  list.remove(a)
  expect(list.baseline.value).toBeUndefined()
  list.restore(report)
  list.clear()
  expect(list.baseline.value).toBeUndefined()
})
test('검수 실패·번호 중복·좌표 없는 자료는 기존 목록과 기준을 건드리지 않는다',async()=>{
  const report=await readDistanceBook(workbook())
  const list=usePlaceCompare()
  list.restore(report)
  const first=list.rows.value
  list.assign('end',first[0])
  for(const invalid of [await readDistanceBook(workbook(false)),{...report,issues:['오류']},
    {...report,start:{...report.start,point:undefined}},
    {...report,rows:report.rows.map(r=>({...r,number:1}))}]){
    expect(()=>list.restore(invalid)).toThrow()
    expect(list.rows.value).toBe(first)
    expect(list.end.value).toBe(first[0])
    expect(list.baseline.value).toBe(report)
  }
})
test('마지막 10번을 출발지로 복원하고 같은 위치의 서로 다른 시설을 구분한다',async()=>{
  const report=await readDistanceBook(distanceWorkbook({start,startIndex:9,coordinates:true,sort:'direct',ascending:true,unavailable:'중단',
    rows:Array.from({length:9},(_,index)=>({index,place:{...start,address:'시설 '+index},direct:0}))}))
  const list=usePlaceCompare()
  list.restore(report)
  expect(list.rows.value).toHaveLength(10)
  expect(list.start.value).toBe(list.rows.value[9])
  list.assign('end',list.rows.value[0])
  expect(list.pair.value).toBeUndefined()
})

async function restoreUI(page:Page,chat=false){
  const ui=await setup(page,chat)
  const review=page.getByRole('dialog',{name:'거리표 엑셀 검수'})
  const btn=(name:string)=>review.getByRole('button',{name,exact:true})
  const open=()=>page.getByRole('button',{name:'거리표 엑셀 검수',exact:true}).filter({visible:true}).last().click()
  const read=async(bytes=workbook())=>{
    await review.locator('input[type=file]').setInputFiles({name:'거리표.xlsx',
      mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(bytes)})
    await expect(review).toContainText('검수 통과')
  }
  const restore=btn('관심 장소 복원')
  const compare=ui.action('재계산 비교')
  let loads=0
  const graph=new Uint32Array([4,2,12701000,12702000,12703000,12712000,
    3601000,3602000,3603000,3612000,0,2,2,2,2,1,2,38000,32000])
  const bytes=gzipSync(Buffer.from(graph.buffer))
  const sha256=createHash('sha256').update(bytes).digest('hex')
  await page.route('**/roads/index.json',async r=>{
    loads++
    await r.fulfill({json:{parts:1,size:bytes.length,sha256}})
  })
  await page.route('**/roads/0.bin?*',r=>r.fulfill({body:bytes}))
  return {...ui,fileReview:review,btn,read,openReview:open,restore,compare,loads:()=>loads}
}
test('단건에서 검색 없이 복원하고 필요한 때만 도로를 재계산해 현재 거리와 연결 전환을 비교한다',async({page})=>{
  const {fileReview,openReview,read,restore,compare,dialog,entries,endpoint,action,queries,loads,leaks}=await restoreUI(page)
  await openReview()
  await read(workbook(false))
  await expect(restore).toHaveCount(0)
  await read()
  await restore.click()
  await expect(fileReview).toHaveCount(0)
  await expect(entries).toHaveCount(4)
  await expect(endpoint(2,'출발지')).toHaveAttribute('aria-pressed','true')
  await expect(entries.first()).toContainText('저장 주소 가온로 2')
  await expect(dialog.locator('.place-pin[data-role=start]')).toHaveText('출2')
  await expect(compare).toBeEnabled()
  expect(loads()).toBe(0)
  await compare.click()
  const line=(n:number)=>dialog.locator('tr[data-number="'+n+'"]')
  await expect(line(1).locator('.saved-road')).toContainText('3,200')
  await expect(line(1).locator('.road-change')).toHaveText('+600 m')
  await expect(line(3).locator('.road-change')).toContainText('미연결 → 연결')
  await expect(line(4).locator('.road-change')).toContainText('연결 → 미연결')
  await action('도로 최단거리순 정렬').click()
  await expect(dialog.locator('tbody tr').first()).toHaveAttribute('data-number','3')
  await expect(line(1).locator('.road-change')).toHaveText('+600 m')
  const [download]=await Promise.all([page.waitForEvent('download'),action('엑셀 저장').click()])
  const now=await readDistanceBook(await readFile(await download.path()))
  expect(now.issues).toEqual([])
  expect(now.coordinates).toBe(false)
  expect(now.rows.find(r=>r.number===1)?.road).toBe(3800)
  expect(now.rows.find(r=>r.number===4)?.road).toBeUndefined()
  await action('비교 목록').click()
  await endpoint(1,'출발지').click()
  await expect(compare).toHaveCount(0)
  await expect(action('거리 비교표')).toBeEnabled()
  await action('취소').click()
  expect(loads()).toBe(1)
  expect([...queries,...leaks]).toEqual([])
})
test('기존 관심 목록 교체는 확인 후에만 적용하며 파일을 바꾸면 확인을 다시 받는다',async({page})=>{
  const {open,collect,dialog,action,endpoint,fileReview,btn,restore,read,entries,compare,queries,loads}=await restoreUI(page)
  await open()
  await collect()
  await endpoint(1,'출발지').click()
  await endpoint(2,'도착지').click()
  await action('엑셀 복원').click()
  await read()
  await restore.click()
  await expect(fileReview).toContainText('기존 관심 장소 2곳')
  await btn('기존 목록 유지').click()
  await expect(fileReview).toHaveCount(0)
  await expect(entries).toHaveCount(2)
  await expect(endpoint(2,'도착지')).toHaveAttribute('aria-pressed','true')
  await action('엑셀 복원').click()
  await read()
  await restore.click()
  await read(workbook(false))
  await expect(btn('목록 교체')).toHaveCount(0)
  await read()
  await expect(btn('목록 교체')).toHaveCount(0)
  await restore.click()
  await btn('목록 교체').click()
  await expect(entries).toHaveCount(4)
  await expect(endpoint(2,'출발지')).toHaveAttribute('aria-pressed','true')
  await expect(dialog.locator('.place-pin[data-role=end]')).toHaveCount(0)
  await expect(compare).toBeEnabled()
  await action('검색 목록').click()
  await expect(dialog.getByRole('textbox',{name:'장소명'})).toHaveValue('중앙역')
  expect(queries).toEqual(['중앙역 1','중앙역 2'])
  expect(loads()).toBe(0)
})
test('320px 챗봇에서 복원 후 두 지점의 직선거리를 재검색 없이 확인한다',async({page})=>{
  await page.setViewportSize({width:320,height:660})
  const {openReview,read,restore,compare,dialog,endpoint,trip,review,last,queries,loads,leaks}=await restoreUI(page,true)
  await openReview()
  await read()
  await restore.click()
  await expect(compare).toBeEnabled()
  expect(await dialog.evaluate(d=>d.scrollWidth-d.clientWidth)).toBeLessThan(2)
  await endpoint(1,'도착지').click()
  await trip.click()
  await expect(review).toContainText('<출발역>')
  await review.getByRole('button',{name:'직선거리',exact:true}).click()
  await expect(last).toContainText('직선거리')
  expect([...queries,...leaks]).toEqual([])
  expect(loads()).toBe(0)
})

test('복원한 도착지를 선택하고 계산을 중단·재시도해도 저장 기준을 유지한다',async({page})=>{
  const {openReview,read,restore,compare,dialog,action,endpoint,leaks}=await restoreUI(page)
  await openReview()
  await read()
  await restore.click()
  await endpoint(3,'도착지').click()
  let stop!:()=>void
  const pending=new Promise<void>(done=>{stop=done})
  let attempts=0
  await page.route('**/roads/0.bin?*',async route=>{
    if(++attempts===1){
      await pending
      await route.abort().catch(()=>{})
    }else if(attempts===2)await route.fulfill({body:'오류'})
    else await route.fallback()
  })
  await compare.click()
  try{
    await expect.poll(()=>attempts).toBe(1)
    await expect(dialog.locator('.place-pin[data-role=end]')).toHaveText('도3')
    await expect(action('변화표 저장')).toBeDisabled()
    await action('도로 계산 중단').click()
    await expect(action('변화표 저장')).toBeDisabled()
    await expect(dialog.locator('.road-change').first()).toHaveText('미비교')
    await expect(dialog.locator('.saved-road').first()).toHaveText('저장 3,200 m')
  }finally{stop()}
  await action('도로 다시 계산').click()
  await expect(dialog.getByRole('alert')).toBeVisible()
  await expect(action('변화표 저장')).toBeDisabled()
  await expect(dialog.locator('.road-change').first()).toHaveText('미비교')
  await action('도로 다시 계산').click()
  await expect(dialog.locator('.road-change').first()).toHaveText('+600 m')
  await expect(dialog.locator('.place-pin[data-role=end]')).toHaveText('도3')
  await action('도착지로 지정').click()
  await expect(endpoint(3,'도착지')).toHaveAttribute('aria-pressed','true')
  expect(leaks).toEqual([])
})

test('처음 복원한 뒤 장소 추가는 직접 검색할 때만 일어나며 저장 기준을 해제한다',async({page})=>{
  const {openReview,read,restore,compare,dialog,action,queries,entries,saved,add,loads}=await restoreUI(page)
  await openReview()
  await read()
  await restore.click()
  await action('검색 목록').click()
  const field=dialog.getByRole('textbox',{name:'장소명',exact:true})
  await expect(field).toHaveValue('')
  expect(queries).toEqual([])
  await field.fill('새봄역')
  await action('지역 검색').click()
  await add(1)
  await saved.click()
  await expect(entries).toHaveCount(5)
  await expect(compare).toHaveCount(0)
  await expect(action('거리 비교표')).toBeEnabled()
  expect(queries).toEqual(['새봄역 1'])
  expect(loads()).toBe(0)
})

test('브이월드 연결 없이 복원하면 파일의 장소를 검색하거나 자동 계산하지 않는다',async({page})=>{
  await page.route('**/map-config',r=>r.fulfill({json:{key:''}}))
  const unexpected:string[]=[]
  page.on('request',r=>{if(/vworld\.kr|\/roads\/|127\.0\.0\.1:18762/.test(r.url()))unexpected.push(r.method())})
  await page.goto('./#geocoding')
  await page.getByRole('button',{name:'거리표 엑셀 검수',exact:true}).click()
  const review=page.getByRole('dialog',{name:'거리표 엑셀 검수'})
  await review.locator('input[type=file]').setInputFiles({name:'거리표.xlsx',
    mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(workbook())})
  await review.getByRole('button',{name:'관심 장소 복원'}).click()
  const dialog=page.getByRole('dialog',{name:'장소 선택'})
  await expect(dialog.getByRole('listitem')).toHaveCount(4)
  await expect(dialog.getByRole('button',{name:'검색 목록'})).not.toBeVisible()
  await expect(dialog.getByRole('button',{name:'재계산 비교'})).toBeEnabled()
  expect(unexpected).toEqual([])
})

test('변화 유형을 바꾸면 표·핀·도착지와 저장 범위를 함께 바꾼다',async({page})=>{
  const {openReview,read,restore,compare,dialog,action,queries,leaks,loads}=await restoreUI(page)
  await openReview()
  await read()
  await restore.click()
  await compare.click()
  const filter=dialog.getByRole('combobox',{name:'변화 유형'})
  const exportChanges=action('변화표 저장')
  const rows=dialog.locator('tbody tr[data-number]')
  const numbers=()=>rows.evaluateAll(nodes=>nodes.map(n=>n.getAttribute('data-number')))
  const download=async(name:string)=>{
    const [file]=await Promise.all([page.waitForEvent('download'),action(name).click()])
    return readFile(await file.path())
  }
  await expect(filter).toBeEnabled()
  await expect(filter.locator('option')).toHaveCount(8)
  await expect(filter.locator('option[value="증가"]')).toContainText('1')
  await action('도로 최단거리순 정렬').click()
  expect(await numbers()).toEqual(['3','1','4'])
  const original=await readXlsxFile(await download('변화표 저장'))
  expect(original[0].data.slice(1).map(r=>r[1])).toEqual([3,1,4])
  expect(original[0].data[0].join('')).not.toContain('경도')
  for(const [kind,num] of [['증가',1],['미연결 → 연결',3],['연결 → 미연결',4]] as const){
    await filter.selectOption(kind)
    expect(await numbers()).toEqual([String(num)])
    await expect(dialog.locator('.place-pin:not([hidden])')).toHaveCount(2)
    await expect(dialog.locator('.place-pin[data-role=end]')).toHaveText('도'+num)
    await expect(dialog.locator('.place-pin[data-role=start]')).toHaveText('출2')
    const hidden=dialog.locator('.place-pin[hidden]')
    await expect(hidden).toHaveCount(2)
    await expect(hidden.first()).not.toBeVisible()
    await expect(hidden.first()).toHaveAttribute('tabindex','-1')
    await expect(rows.locator('button')).toHaveAttribute('aria-pressed','true')
    await expect(action('도착지로 지정')).toBeEnabled()
  }
  await filter.selectOption('감소')
  await expect(rows).toHaveCount(0)
  await expect(dialog).toContainText('해당하는 목적지가 없습니다')
  await expect(dialog.locator('.place-pin[data-role=end]')).toHaveCount(0)
  await expect(exportChanges).toBeDisabled()
  await expect(action('도착지로 지정')).toBeDisabled()
  await filter.selectOption('증가')
  const report=await readXlsxFile(await download('변화표 저장'))
  expect(report.map(s=>s.sheet)).toEqual(['거리 변화','비교 기준'])
  expect(report[0].data).toHaveLength(2)
  expect(report[0].data[1].slice(5,9)).toEqual([3200,3800,600,'증가'])
  expect(report[0].data[1][1]).toBe(1)
  expect(report[1].data).toContainEqual(['변화 유형','증가'])
  await dialog.getByRole('checkbox',{name:'좌표 포함'}).check()
  const geo=await readXlsxFile(await download('변화표 저장'))
  expect(geo[0].data[1].slice(-4)).toEqual([start.lon,start.lat,place(2).lon,place(2).lat])
  const reusable=await readDistanceBook(await download('엑셀 저장'))
  expect(reusable.issues).toEqual([])
  expect(reusable.rows.map(r=>r.number)).toEqual([3,1,4])
  await action('비교 목록').click()
  await expect(dialog.locator('.place-pin[hidden]')).toHaveCount(0)
  await compare.click()
  await expect(filter).toHaveValue('전체')
  await expect(rows).toHaveCount(3)
  await expect(dialog.getByRole('checkbox',{name:'좌표 포함'})).not.toBeChecked()
  await expect(filter).toBeEnabled()
  expect(loads()).toBe(1)
  expect([...queries,...leaks]).toEqual([])
})

test('모바일의 거리 변화표는 화면을 넘지 않고 좌표 없이 기본 저장한다',async({page})=>{
  await page.setViewportSize({width:320,height:680})
  const {openReview,read,restore,compare,dialog,action}=await restoreUI(page,true)
  await openReview()
  await read()
  await restore.click()
  await compare.click()
  const filter=dialog.getByRole('combobox',{name:'변화 유형'})
  await expect(filter).toBeEnabled()
  await filter.selectOption('미연결 → 연결')
  for(const width of [320,390,661,768,1024,1440]){
    await page.setViewportSize({width,height:width<661?680:760})
    for(const p of [dialog,dialog.locator('.excel-controls'),dialog.locator('.distances')]){
      expect(await p.evaluate(d=>d.scrollWidth-d.clientWidth),'폭 '+width).toBeLessThan(2)
    }
    await expect(action('변화표 저장')).toBeInViewport()
    await expect(filter).toBeInViewport()
    expect(await dialog.locator('.distance-scroll').evaluate(d=>d.clientHeight)).toBeGreaterThan(84)
  }
  await expect(dialog.getByRole('checkbox',{name:'좌표 포함'})).not.toBeChecked()
  const [file]=await Promise.all([page.waitForEvent('download'),action('변화표 저장').click()])
  const saved=await readXlsxFile(await readFile(await file.path()))
  expect(saved[0].data[1].slice(5,9)).toEqual([null,3200,null,'미연결 → 연결'])
})

test('감소·동일·미연결 유지를 구분하고 감소량의 부호를 보존한다',async({page})=>{
  const {openReview,read,restore,compare,dialog,action}=await restoreUI(page)
  await openReview()
  await read(distanceWorkbook({start,startIndex:1,coordinates:true,sort:'direct',ascending:true,rows:[
    {place:place(2),index:0,direct:direct(2),path:{meters:4100,startGap:0,endGap:0}},
    {place:place(3),index:2,direct:direct(3),path:{meters:3200,startGap:0,endGap:0}},
    {place:place(12),index:3,direct:direct(12),reason:'미연결'}
  ]}))
  await restore.click()
  await compare.click()
  const filter=dialog.getByRole('combobox',{name:'변화 유형'})
  await expect(filter).toBeEnabled()
  for(const [kind,num] of [['동일','3'],['미연결 유지','4'],['감소','1']]){
    await filter.selectOption(kind)
    await expect(dialog.locator('tbody tr')).toHaveAttribute('data-number',num)
  }
  const [result]=await Promise.all([page.waitForEvent('download'),action('변화표 저장').click()])
  const [sheet]=await readXlsxFile(await readFile(await result.path()))
  expect(sheet.data[1].slice(5,9)).toEqual([4100,3800,-300,'감소'])
})

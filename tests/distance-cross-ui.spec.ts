import {createHash} from 'node:crypto'
import {gzipSync} from 'node:zlib'
import {readFile} from 'node:fs/promises'
import readXlsxFile from 'read-excel-file/universal-single-thread'
import {test,expect,type Page} from '@playwright/test'
import {strFromU8,strToU8,unzipSync,zipSync} from 'fflate'
import {setup} from './compareFixture'
import {straight} from '../src/features/chat/spatial'
import {distanceWorkbook} from '../src/features/map/distanceWorkbook'
import {readDistanceBook} from '../src/features/map/distanceReader'
import {changeWorkbook} from '../src/features/map/changeWorkbook'
import {readChangeBook} from '../src/features/map/changeReader'

async function files(include=true){
  const start={address:'가온역',road:'가온로 1',lon:127,lat:37}
  const distances=(meters:number[])=>meters.map((m,i)=>{
    const place={...start,address:['가람역','누리역','새봄역'][i],lon:127+0.01*(i+1),road:'가온로 '+(i+2)}
    return {index:i+1,place,direct:straight([start.lon,start.lat],[place.lon,place.lat]),path:{meters:m,startGap:0,endGap:0}}
  })
  const options={start,startIndex:0,sort:'direct' as const,ascending:true,coordinates:true}
  const previous=distanceWorkbook({...options,rows:distances([1200,3000,3400])})
  const rows=distances([1400,2800,3800])
  const current=distanceWorkbook({...options,rows,coordinates:false})
  const changes=changeWorkbook({...options,rows,filter:'증가',baseline:await readDistanceBook(previous)})
  // 증가한 2곳 중 하나를 지우고 기준 건수까지 1로 바꾸면 단독 검수는 통과한다.
  const parts=unzipSync(changes)
  for(const n of [1,2]){
    const path='xl/worksheets/sheet'+n+'.xml'
    const xml=strFromU8(parts[path])
    parts[path]=strToU8(n===1?xml.replace(/<row r="3">.*?<\/row>/,''):xml.replace('r="B7" s="0"><v>2','r="B7" s="0"><v>1'))
  }
  const omitted=zipSync(parts)
  expect((await readChangeBook(omitted)).issues).toEqual([])
  const mixed=changeWorkbook({...options,rows:distances([1450,3200,3200]),coordinates:include,filter:'증가',baseline:await readDistanceBook(previous)})
  const first=include?previous:distanceWorkbook({...options,coordinates:false,rows:distances([1200,3000,3400])})
  return {previous:first,current,changes,omitted,mixed}
}

async function screen(page:Page,chat=false){
  const {queries,leaks}=await setup(page,chat)
  let roads=0
  page.on('request',r=>{if(r.url().includes('/roads/'))roads++})
  await page.getByRole('button',{name:'거리표 엑셀 검수',exact:true}).filter({visible:true}).last().click()
  const dialog=page.getByRole('dialog',{name:'거리표 엑셀 검수'})
  const button=(name:string)=>dialog.getByRole('button',{name,exact:true})
  const mode=button('3개 파일 교차 검수')
  await mode.click()
  const run=button('교차 검수 실행')
  const open=(label:string,bytes:Uint8Array,name='거리표.xlsx')=>dialog.locator('input[type=file][aria-label="'+label+'"]').setInputFiles({
    name,mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(bytes)})
  return {dialog,open,run,button,mode,queries,leaks,roads:()=>roads}
}

test('기준 건수까지 고친 선별 변화표에서 빠진 장소를 찾아내고 파일을 바꾸면 이전 판정을 비운다',async({page})=>{
  const {dialog,open,run,button,mode,queries,leaks,roads}=await screen(page)
  const {previous,current,changes,omitted}=await files()
  const table=dialog.getByRole('table',{name:'거리표 교차 검수 결과'})
  await expect(run).toBeDisabled()
  await open('이전 거리표',previous)
  await open('현재 거리표',current)
  await expect(run).toBeDisabled()
  await open('변화표',omitted)
  await run.click()
  await expect(dialog).toContainText('누락 1곳')
  await expect(table.locator('tbody tr')).toHaveCount(2)
  const missing=table.locator('tbody tr').first()
  await expect(missing).toContainText('4번 · 새봄역')
  await expect(missing).toContainText('누락')
  await expect(missing).toContainText('가온로 4')
  await expect(missing).toContainText('증가')
  await expect(table).not.toContainText('누리역')
  await expect(button('관심 장소 복원')).toHaveCount(0)
  await open('변화표',changes)
  await expect(table).toHaveCount(0)
  await run.click()
  await expect(dialog).toContainText('교차 검수 통과')
  await expect(dialog).toContainText('누락 0곳')
  await button('파일 1개 검수').click()
  await expect(table).toHaveCount(0)
  await expect(button('엑셀 선택')).toBeVisible()
  await mode.click()
  await expect(run).toBeDisabled()
  expect([...queries,...leaks]).toEqual([])
  expect(roads()).toBe(0)
})

test('각 파일의 확장자·크기·역할·수식을 확인하고 모바일에서 안전하게 재검수한다',async({page})=>{
  await page.setViewportSize({width:320,height:668})
  const {dialog,open,run,queries,leaks,roads}=await screen(page,true)
  const {previous,current,changes,omitted}=await files()
  await open('이전 거리표',previous)
  await open('현재 거리표',current)
  const alert=dialog.getByRole('alert')
  for(const [bytes,name,message] of [
    [changes,'변화표.xlsm','XLSX'],[new Uint8Array(1024*1024+1),'변화표.xlsx','1MB'],[current,'현재.xlsx','변화표']
  ] as const){
    await open('변화표',bytes,name)
    await run.click()
    await expect(alert).toContainText(message)
  }
  const parts=unzipSync(previous),path='xl/worksheets/sheet1.xml'
  parts[path]=strToU8(strFromU8(parts[path]).replace('<v>1200</v>','<f>1200</f><v>1200</v>'))
  await open('이전 거리표',zipSync(parts))
  await open('변화표',changes)
  await run.click()
  await expect(alert).toContainText('이전 거리표')
  await open('이전 거리표',previous)
  await open('현재 거리표',changes)
  await run.click()
  await expect(alert).toContainText('현재 거리표')
  await open('현재 거리표',current)
  await open('변화표',omitted,'아주긴이름'.repeat(12)+'.xlsx')
  await run.click()
  await expect(dialog).toContainText('누락 1곳')
  await expect(dialog.locator('tbody tr').first()).toBeInViewport()
  for(const width of [320,390,560,768,1440]){
    await page.setViewportSize({width,height:680})
    expect(await dialog.locator('.run p').evaluate(d=>d.clientWidth),'폭 '+width).toBeGreaterThan(118)
    expect(await dialog.locator('.run').evaluate(d=>d.scrollWidth-d.clientWidth)).toBeLessThan(2)
    for(const section of [dialog,dialog.locator('.scroll-table')])
      expect(await section.evaluate(d=>d.scrollWidth-d.clientWidth),'폭 '+width).toBeLessThan(2)
  }
  expect([...queries,...leaks]).toEqual([])
  expect(roads()).toBe(0)
})

async function errors(page:Page,include=true){
  const ui=await screen(page,true)
  const {previous,current,changes,mixed}=await files(include)
  await ui.open('이전 거리표',previous)
  await ui.open('현재 거리표',current)
  await ui.open('변화표',mixed)
  await ui.run.click()
  for(const kind of ['누락','대상 외','불일치'])await expect(ui.dialog).toContainText(kind+' 1곳')
  const save=async()=>{
    const [d]=await Promise.all([page.waitForEvent('download'),ui.button('오류 엑셀 저장').click()])
    return readXlsxFile(await readFile(await d.path()))
  }
  const coords=ui.dialog.getByRole('checkbox',{name:'좌표 포함',exact:true})
  const map=ui.dialog.getByRole('region',{name:'교차 검수 오류 지도'})
  return {...ui,coords,map,save,changes}
}

test('오류 지도는 브이월드 없이 세 유형과 원본 위치를 연결하고 오류 엑셀은 선택한 좌표만 넣는다',async({page})=>{
  const {dialog,map,button,coords,open,run,save,changes,queries,leaks,roads}=await errors(page)
  const rows=dialog.locator('tbody tr')
  await expect(map).toHaveCount(0)
  await expect(coords).not.toBeChecked()
  for(const [name,number,lon] of [['새봄역',4,'127.030000'],['누리역',3,'127.020000'],['가람역',2,'127.010000']] as const){
    await button(number+'번 '+name+' 지도에서 찾기').click()
    await expect(map).toBeVisible()
    await expect(map).toContainText(lon)
    await expect(map).toContainText('이전 거리표')
    await expect(map.getByRole('button',{name:number+'번 오류 위치 '+name})).toHaveAttribute('aria-pressed','true')
    await expect(rows.filter({hasText:name}).getByRole('button')).toHaveAttribute('aria-pressed','true')
  }
  await button('오류 전체 보기').click()
  await expect(map.getByRole('button',{name:/번 오류 위치/})).toHaveCount(3)
  await button('4번 오류 위치 새봄역').click()
  await expect(map).toContainText('127.030000')
  await button('오류 지도 확대').click()
  await button('오류 지도 축소').click()
  for(const width of [320,390,560,768,1440]){
    await page.setViewportSize({width,height:width<561?668:800})
    for(const area of [dialog,map,dialog.locator('.scroll-table'),dialog.locator('.error-tools')])
      expect(await area.evaluate(el=>el.scrollWidth-el.clientWidth),'폭 '+width).toBeLessThan(2)
  }
  const [plain,summary]=await save()
  expect(plain.sheet).toBe('교차 검수 오류')
  expect(plain.data[0].join('')).not.toContain('경도')
  expect(plain.data.slice(1).map(r=>r.slice(0,3))).toEqual([['누락',4,'새봄역'],['대상 외',3,'누리역'],['불일치',2,'가람역']])
  expect(summary.data).toContainEqual(['좌표 저장','제외'])
  await coords.check()
  const [geo]=await save()
  expect(geo.data[1].slice(-3)).toEqual(['이전 거리표',127.03,37])
  expect(geo.data[2].slice(4,7)).toEqual([3,3,3])
  await open('변화표',changes)
  await expect(map).toHaveCount(0)
  await run.click()
  await expect(dialog).toContainText('교차 검수 통과')
  await expect(button('오류 엑셀 저장')).toHaveCount(0)
  await open('변화표', (await files()).omitted)
  await run.click()
  await expect(coords).not.toBeChecked()
  expect(roads()).toBe(0)
  expect([...queries,...leaks]).toEqual([])
})

test('좌표가 없는 오류는 위치를 추정하지 않고 목록과 엑셀에 남긴다',async({page})=>{
  const {dialog,button,map,coords,save,roads}=await errors(page,false)
  await expect(map).toHaveCount(0)
  await expect(dialog.locator('tbody tr')).toHaveCount(3)
  await expect(dialog.locator('tbody button')).toHaveCount(0)
  await expect(dialog).toContainText('좌표 없음')
  await expect(coords).toBeDisabled()
  await expect(button('오류 지도')).toBeDisabled()
  const [plain]=await save()
  expect(plain.data).toHaveLength(4)
  expect(plain.data[0]).not.toContain('경도')
  expect(roads()).toBe(0)
})

test('주변 도로는 직접 선택할 때만 고정 주소로 불러오며 오류 위치 변경 시 이전 도로는 사라진다',async({page})=>{
  let send:()=>void
  const waiting=new Promise<void>(resolve=>{send=resolve})
  const urls:string[]=[]
  const graph=new Uint32Array([3,3,12702900,12703000,12703100,3700000,3700000,3700100,0,1,3,3,1,0,2,900,900,1200])
  const data=gzipSync(Buffer.from(graph.buffer))
  const sha256=createHash('sha256').update(data).digest('hex')
  await page.route('**/roads/**',async route=>{
    const url=new URL(route.request().url())
    urls.push(url.pathname+url.search)
    if(url.pathname==='/roads/index.json')return route.fulfill({json:{sha256,parts:1,size:data.length}})
    await waiting
    await route.fulfill({body:data})
  })
  const {button,map,dialog}=await errors(page)
  await page.setViewportSize({width:320,height:668})
  await button('4번 새봄역 지도에서 찾기').click()
  await expect(button('주변 도로 보기')).toBeInViewport({ratio:.95})
  expect(urls).toHaveLength(0)
  await button('주변 도로 보기').click()
  await expect.poll(()=>urls.length).toBe(2)
  await button('오류 지도 확대').click()
  await button('오류 지도 확대').focus()
  const frame=await map.locator('.surface svg').getAttribute('viewBox')
  send!()
  await expect(map.locator('path.roads')).toHaveAttribute('d',/M/)
  await expect(map.locator('.surface svg')).toHaveAttribute('viewBox',frame!)
  await expect(button('오류 지도 확대')).toBeFocused()
  await page.setViewportSize({width:1440,height:900})
  await expect.poll(async()=>Math.abs((await dialog.locator('.scroll-table').boundingBox())!.y-(await map.boundingBox())!.y)).toBeLessThan(2)
  expect(urls).toEqual(['/roads/index.json','/roads/0.bin?v='+sha256])
  await button('3번 누리역 지도에서 찾기').click()
  await expect(map.locator('path.roads')).toHaveCount(0)
  await button('오류 지도 닫기').click()
  await expect(map).toHaveCount(0)
})

test('도로망 연결이 끊겨도 오류 핀과 엑셀을 유지하고 위치 변경 뒤 늦게 온 응답을 버린다',async({page})=>{
  let release:()=>void
  const delayed=new Promise<void>(done=>{release=done})
  let calls=0
  await page.route('**/roads/**',async route=>{
    if(++calls===2)await delayed
    await route.abort()
  })
  const {button,map,save,open,changes}=await errors(page)
  await button('4번 새봄역 지도에서 찾기').click()
  await button('주변 도로 보기').click()
  await expect(map).toContainText('좌표 지도에서 확인')
  await expect(map).toContainText('127.030000')
  const [sheet]=await save()
  expect(sheet.data[1][0]).toBe('누락')
  await button('주변 도로 보기').click()
  await expect.poll(()=>calls).toBe(2)
  await button('3번 누리역 지도에서 찾기').click()
  release!()
  await expect(map).toContainText('127.020000')
  await expect(map).not.toContainText('도로망을 열지 못했습니다')
  await expect(button('주변 도로 보기')).toBeEnabled()
  await open('변화표',changes)
  await expect(map).toHaveCount(0)
})

test('수정한 변화표를 여러 번 골라도 첫 판정을 기준으로 자동 비교하고 지도와 엑셀은 수정본만 쓴다',async({page})=>{
  const {dialog,open,map,coords,button,save,changes,roads,leaks,queries}=await errors(page)
  const {omitted,current,mixed}=await files()
  const comparison=dialog.getByRole('region',{name:'수정 전후 오류 비교'})
  const revise='수정한 변화표'
  await coords.check()
  await button('2번 가람역 지도에서 찾기').click()
  await expect(map).toBeVisible()
  await open(revise,omitted)
  await expect(comparison).toContainText('해소 2곳')
  await expect(comparison).toContainText('남음 1곳')
  await expect(comparison).toContainText('신규 0곳')
  await expect(comparison.getByRole('listitem').filter({hasText:'새봄역'})).toContainText(/남음.*누락.*누락/)
  await expect(comparison.getByRole('listitem').filter({hasText:'가람역'})).toContainText(/해소.*불일치.*일치/)
  await expect(map).toHaveCount(0)
  await expect(coords).not.toBeChecked()
  await expect(button('2번 가람역 지도에서 찾기')).toHaveCount(0)
  await button('오류 지도').click()
  await expect(map.getByRole('button',{name:/번 오류 위치/})).toHaveCount(1)
  const [sheet]=await save()
  expect(sheet.data.slice(1).map(r=>r.slice(0,3))).toEqual([['누락',4,'새봄역']])
  expect(sheet.data[0]).not.toContain('경도')
  await open(revise,changes)
  await expect(comparison).toContainText('해소 3곳')
  await expect(dialog).toContainText('교차 검수 통과')
  await expect(button('오류 엑셀 저장')).toHaveCount(0)
  await open('변화표',changes)
  await expect(comparison).toHaveCount(0)
  await dialog.getByRole('button',{name:'교차 검수 실행'}).click()
  await expect(dialog).toContainText('교차 검수 통과')
  await open(revise,mixed)
  await expect(comparison).toContainText('신규 3곳')
  await open('현재 거리표',current)
  await expect(comparison).toHaveCount(0)
  await expect(dialog.locator('input[aria-label="수정한 변화표"]')).toHaveCount(0)
  expect(roads()).toBe(0)
  expect([...queries,...leaks]).toEqual([])
})

test('수정한 변화표의 다른 필터·수식·형식 오류를 막고 같은 이름의 파일로 재시도한다',async({page})=>{
  await page.setViewportSize({width:320,height:668})
  const {dialog,open,button,changes,leaks,queries,roads}=await errors(page)
  const revise='수정한 변화표'
  const edit=(sheet:number,from:string,to:string)=>{
    const parts=unzipSync(changes),path='xl/worksheets/sheet'+sheet+'.xml'
    const xml=strFromU8(parts[path])
    expect(xml).toContain(from)
    parts[path]=strToU8(xml.replace(from,to))
    return zipSync(parts)
  }
  const comparison=dialog.getByRole('region',{name:'수정 전후 오류 비교'})
  await open(revise,changes)
  await expect(comparison).toContainText('해소 3곳')
  for(const [bytes,name,message] of [
    [changes,'변화표.xlsm','XLSX'],[new Uint8Array(1024*1024+1),'변화표.xlsx','1MB'],
    [edit(2,'증가','전체'),'변화표.xlsx','같은 필터'],
    [edit(1,'<v>1400</v>','<f>1400</f><v>1400</v>'),'변화표.xlsx','변화표']
  ] as const){
    await open(revise,bytes,name)
    await expect(dialog.getByRole('alert')).toContainText(message)
    await expect(comparison).toHaveCount(0)
    await expect(dialog.getByRole('table')).toHaveCount(0)
  }
  await open(revise,changes,'수정본'.repeat(40)+'.xlsx')
  await expect(comparison).toContainText('해소 3곳')
  await expect(comparison.getByText('해소 3곳')).toBeInViewport()
  for(const width of [320,390,560,768,1440]){
    await page.setViewportSize({width,height:680})
    for(const area of [dialog,comparison,dialog.locator('.cross')])
      expect(await area.evaluate(el=>el.scrollWidth-el.clientWidth),'폭 '+width).toBeLessThan(2)
  }
  await button('파일 1개 검수').click()
  await expect(comparison).toHaveCount(0)
  await button('3개 파일 교차 검수').click()
  await expect(button('교차 검수 실행')).toBeDisabled()
  expect([...queries,...leaks]).toEqual([])
  expect(roads()).toBe(0)
})

test('수정한 변화표에 원본 밖 번호와 기준 건수 오류가 있으면 지도 번호의 해소와 분리한다',async({page})=>{
  const {dialog,open,changes}=await errors(page)
  const path='xl/worksheets/sheet1.xml',parts=unzipSync(changes)
  parts[path]=strToU8(strFromU8(parts[path]).replace('r="B2" s="0"><v>2','r="B2" s="0"><v>1'))
  const broken=zipSync(parts)
  const panel=dialog.getByRole('region',{name:'수정 전후 오류 비교'})
  await open('수정한 변화표',broken)
  await expect(panel).toContainText('수정 후 2행')
  await expect(panel).toContainText('남음 1곳')
  await expect(dialog).not.toContainText('교차 검수 통과')
  await open('변화표',broken)
  await dialog.getByRole('button',{name:'교차 검수 실행'}).click()
  await expect(dialog.getByLabel('변화표 내부 오류',{exact:true})).toBeVisible()
  const counts=unzipSync(changes),info='xl/worksheets/sheet2.xml'
  // 전체 건수만 틀리게 한다. 저장 개수를 줄이면 순서 범위까지 잘못되므로 행 자체도 오류가 된다.
  counts[info]=strToU8(strFromU8(counts[info]).replace('r="B6" s="0"><v>3','r="B6" s="0"><v>4'))
  await open('수정한 변화표',zipSync(counts))
  await expect(panel).toContainText('수정 전 2행')
  await expect(panel).toContainText('해소 1곳')
  await panel.locator('summary').click()
  await expect(panel.getByLabel('수정 전 변화표 내부 오류')).toContainText('출발지 번호')
  await expect(dialog.getByLabel('변화표 내부 오류',{exact:true})).toContainText('전체 목적지 수 불일치')
  await expect(panel).toContainText('남음 0곳')
  await expect(panel).toContainText('신규 0곳')
  await expect(dialog.getByLabel('변화표 내부 오류',{exact:true})).toBeVisible()
  await expect(dialog).not.toContainText('교차 검수 통과')
})

test('수정한 변화표에만 좌표가 있으면 검증하지 못한 위치와 바뀐 번호를 알린다',async({page})=>{
  const {dialog,open,run}=await screen(page)
  const {previous,current,changes}=await files(false)
  await open('이전 거리표',previous)
  await open('현재 거리표',current)
  await open('변화표',changes)
  await run.click()
  await expect(dialog).toContainText('교차 검수 통과')
  const parts=unzipSync(changes),path='xl/worksheets/sheet1.xml'
  parts[path]=strToU8(strFromU8(parts[path]).replace('<v>127.01</v>','<v>126.99</v>'))
  await open('수정한 변화표',zipSync(parts))
  const panel=dialog.getByRole('region',{name:'수정 전후 오류 비교'})
  await expect(panel).toContainText('두 거리표에 좌표가 없어')
  await expect(panel).toContainText('위치가 바뀐 장소 · 2번')
})

test('비교 보고서 엑셀은 수정본만의 오류 엑셀과 분리하고 전후 판정과 좌표 설정을 실제 파일로 확인한다',async({page})=>{
  const {dialog,open,button,changes,coords,queries,leaks,roads}=await errors(page)
  const {omitted,current}=await files()
  const area=dialog.getByRole('region',{name:'수정 전후 오류 비교'})
  const include=area.getByRole('checkbox',{name:'보고서 좌표 포함'})
  const report=button('비교 보고서 엑셀 저장')
  const save=async()=>{
    const [d]=await Promise.all([page.waitForEvent('download'),report.click()])
    return {name:d.suggestedFilename(),book:await readXlsxFile(await readFile(await d.path()))}
  }
  await expect(report).toHaveCount(0)
  await open('수정한 변화표',omitted,'내부파일이름.xlsx')
  await expect(report).toBeEnabled()
  await expect(include).not.toBeChecked()
  await coords.check()
  const plain=await save()
  expect(plain.name).toBe('수정-전후-비교.xlsx')
  expect(plain.book.map(s=>s.sheet)).toEqual(['비교 요약','장소별 오류 변화','지도 번호 확인','변화표 내부 오류'])
  const [summary,places]=plain.book
  expect(summary.data).toEqual(expect.arrayContaining([['해소',2],['남음',1],['신규',0],['좌표 저장','제외']]))
  expect(places.data[0]).toHaveLength(10)
  expect(places.data.slice(1).map(r=>r.slice(0,3))).toEqual([['해소',2,'가람역'],['해소',3,'누리역'],['남음',4,'새봄역']])
  expect(JSON.stringify(plain.book)).not.toMatch(/경도|위도|127\.03|내부파일이름/)
  await coords.uncheck()
  await include.check()
  await expect(coords).not.toBeChecked()
  const geo=await save()
  expect(geo.name).toBe('수정-전후-비교-좌표포함.xlsx')
  expect(geo.book[1].data[3].slice(-6)).toEqual(['이전 거리표',127.03,37,'이전 거리표',127.03,37])
  for(const width of [320,390,560,768,1440]){
    await page.setViewportSize({width,height:690})
    expect(await area.evaluate(el=>el.scrollWidth-el.clientWidth),'폭 '+width).toBeLessThan(2)
  }
  await open('수정한 변화표',changes)
  await expect(area).toContainText('해소 3곳')
  await expect(include).not.toBeChecked()
  await expect(button('오류 엑셀 저장')).toHaveCount(0)
  const clean=await save()
  expect(clean.book[0].data).toEqual(expect.arrayContaining([['수정 후 판정','교차 검수 통과'],['해소',3],['좌표 저장','제외']]))
  await open('수정한 변화표',current)
  await expect(dialog.getByRole('alert')).toBeVisible()
  await expect(report).toHaveCount(0)
  await open('수정한 변화표',omitted)
  await expect(report).toBeEnabled()
  await open('현재 거리표',current)
  await expect(report).toHaveCount(0)
  expect([...queries,...leaks]).toEqual([])
  expect(roads()).toBe(0)
})

test('비교 보고서 엑셀은 오류 좌표가 없을 때에도 전후 판정과 장소를 저장한다',async({page})=>{
  const {dialog,open,button}=await errors(page,false)
  const {mixed}=await files(false)
  await open('수정한 변화표',mixed)
  await expect(dialog.getByRole('checkbox',{name:'보고서 좌표 포함'})).toBeDisabled()
  const [d]=await Promise.all([page.waitForEvent('download'),button('비교 보고서 엑셀 저장').click()])
  const [summary,places]=await readXlsxFile(await readFile(await d.path()))
  expect(summary.data).toEqual(expect.arrayContaining([['해소',0],['남음',3],['신규',0]]))
  expect(places.data).toHaveLength(4)
  expect(places.data[0]).toHaveLength(10)
})

import {test,expect,type Page} from '@playwright/test'
import {changeWorkbook} from '../src/features/map/changeWorkbook'
import {distanceWorkbook} from '../src/features/map/distanceWorkbook'
import {readDistanceBook} from '../src/features/map/distanceReader'
import {straight} from '../src/features/chat/spatial'
import {strFromU8,strToU8,unzipSync,zipSync} from 'fflate'
import {setup} from './compareFixture'

const start={address:'<출발역>',road:'가온로 1',lon:126.98,lat:37.565}
const a={address:'=가람역',road:'가온로 2',lon:127.03,lat:37.52}
const b={address:'두리역',road:'새봄로 3',lon:129.076,lat:35.18}
const direct=(p:typeof a)=>straight([start.lon,start.lat],[p.lon,p.lat])
function file(coordinates=true){
  return distanceWorkbook({start,startIndex:1,coordinates,sort:'road',ascending:false,rows:[
    {place:b,index:2,direct:direct(b),path:{meters:388000,startGap:0,endGap:35}},
    {place:a,index:0,direct:direct(a),reason:'도로를 찾지 못했습니다'}
  ]})
}
function edit(bytes:Uint8Array,transform:(xml:string)=>string,n=1){
  const parts=unzipSync(bytes),key='xl/worksheets/sheet'+n+'.xml'
  const source=strFromU8(parts[key])
  const result=transform(source)
  expect(result!==source).toBe(true)
  parts[key]=strToU8(result)
  return zipSync(parts)
}
const duplicate=()=>edit(file(),s=>s.replace('r="A3" s="0"><v>2','r="A3" s="0"><v>1').replace('r="B3" s="0"><v>1','r="B3" s="0"><v>3'))
const missing=()=>edit(file(),s=>s.replace(/<row r="2">.*?<\/row>/,''))
const check=async(bytes:Uint8Array)=>(await readDistanceBook(bytes)).issues.join('\n')

test('53단계 두 형식의 비교표에서 출발 번호, 경위도, 텍스트와 도로 미연결을 복원한다',async()=>{
  for(const include of [false,true]){
    const result=await readDistanceBook(file(include))
    expect(result.issues).toEqual([])
    expect(result.start.number).toBe(2)
    expect(result.start.name).toBe('<출발역>')
    expect(result.start.point).toEqual(include?[start.lon,start.lat]:undefined)
    expect(result.rows.map(r=>r.number)).toEqual([3,1])
    expect(result.rows[1].name).toBe('=가람역')
    expect(result.rows[1].point).toEqual(include?[a.lon,a.lat]:undefined)
    expect(result.rows[1].road).toBeUndefined()
    expect(result.connected).toBe(1)
    expect(result.expected).toBe(2)
  }
})
test('한 행을 지우거나 중복으로 채워도 순서·지도 번호와 기준 건수를 각각 대조한다',async()=>{
  const removed=missing()
  expect((await readDistanceBook(removed)).rows[0].line).toBe(3)
  expect(await check(removed)).toMatch(/목적지 수.*2.*1/)
  expect(await check(missing())).toMatch(/도로 연결 수.*1.*0/)
  const same=await check(duplicate())
  for(const reason of ['지도 번호 1번 누락','지도 번호 3번 중복','순서 1번 중복','순서 2번 누락'])expect(same).toContain(reason)
  expect(await check(edit(file(),s=>s.replace(/<row r="[23]">.*?<\/row>/g,'')))).toContain('목적지 수')
  expect(await check(edit(file(),s=>s.replace('r="B2" s="0"><v>3','r="B2" s="0"><v>2')))).toContain('출발지')
})
test('엑셀에서 행 정렬을 바꿔도 저장 순서로 읽고 같은 위치의 다른 시설을 허용한다',async()=>{
  const reversed=edit(file(),s=>s.replace(/(<row r="2">.*?<\/row>)(<row r="3">.*?<\/row>)/,
    (_,one,two)=>two.replace(/3"/g,'2"')+one.replace(/2"/g,'3"')))
  const result=await readDistanceBook(reversed)
  expect(result.issues).toEqual([])
  expect(result.rows.map(r=>r.number)).toEqual([3,1])
  const nearby=distanceWorkbook({start,startIndex:0,coordinates:true,sort:'direct',ascending:true,unavailable:'중단',
    rows:[{index:1,place:{...start,address:'새봄역'},direct:0}]})
  expect(await check(nearby)).toBe('')
  expect(await check(edit(nearby,s=>s.replace('새봄역','&lt;출발역&gt;')))).toContain('장소 중복')
})
test('출발 좌표, 국내 범위, 직선거리와 도로 결과의 모순을 행 단위로 찾는다',async()=>{
  const invalid=await check(edit(file(),s=>s.replace('126.98','125.98').replace('127.03','179.03').replace('388000','0')))
  expect(invalid).toContain('출발지 좌표')
  expect(invalid).toContain('목적지 좌표')
  expect(invalid).toContain('도로')
  expect(await check(edit(file(),s=>s.replace('129.076','129.176')))).toContain('직선거리')
  expect(await check(edit(file(false),s=>s.replace('도로를 찾지 못했습니다','연결')))).toContain('도로')
})
test('엑셀의 물리적 행 순서와 별개로 저장 순서 번호와 정렬 기준을 맞춰 본다',async()=>{
  const changed=edit(file(),s=>s.replace('r="A2" s="0"><v>1','r="A2" s="0"><v>2').replace('r="A3" s="0"><v>2','r="A3" s="0"><v>1'))
  expect(await check(changed)).toContain('정렬 기준과 순서 불일치')
  expect(await check(edit(file(),s=>s.replace('도로 최단거리','직선거리').replace('내림차순','오름차순'),2))).toContain('정렬 기준과 순서 불일치')
})

test('다른 문서, 잘못된 비교 기준, 좌표 표시와 열 수 불일치는 열지 않는다',async()=>{
  for(const bytes of [
    edit(file(),s=>s.replace('지도 번호','일련 번호')),
    edit(file(),s=>s.replace('도로 연결 수','목적지 수'),2),
    edit(file(),s=>s.replace('r="B5" s="0"><v>2','r="B5" s="0"><v>1000'),2),
    edit(file(false),s=>s.replace('제외','포함 · WGS 84 (EPSG:4326) · 경도, 위도 순'),2)
  ])await expect(readDistanceBook(bytes)).rejects.toThrow()
})

async function review(page:Page,chat=false){
  const ui=await setup(page,chat)
  const button=page.getByRole('button',{name:'거리표 엑셀 검수',exact:true}).filter({visible:true}).last()
  await button.click()
  const dialog=page.getByRole('dialog',{name:'거리표 엑셀 검수'})
  const open=(bytes:Uint8Array,name='거리표.xlsx')=>dialog.locator('input[type=file]').setInputFiles({
    name,mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(bytes)})
  const map=dialog.getByRole('button',{name:'지도에서 보기'})
  return {...ui,button,dialog,open,map}
}
test('단건 조회에서 검색 없이 파일을 바꿔 검수하고 잘못된 표는 지도에서 제외한다',async({page})=>{
  const {open,dialog,map,button,queries,leaks}=await review(page)
  await open(file(false))
  await expect(dialog).toContainText('검수 통과')
  await expect(dialog).toContainText('좌표 미포함')
  await expect(map).toHaveCount(0)
  await open(duplicate())
  await expect(dialog).toContainText('지도 번호 3번 중복')
  await expect(map).toHaveCount(0)
  await open(missing())
  await expect(dialog).toContainText('목적지 수 불일치')
  await open(file(),'거리표.xlsm')
  await expect(dialog.getByRole('alert')).toContainText('XLSX')
  await open(new Uint8Array(1024*1024+1))
  await expect(dialog.getByRole('alert')).toContainText('1MB')
  await open(new Uint8Array([1,2,3]))
  await expect(dialog.getByRole('alert')).toContainText('엑셀')
  await open(file(false))
  await expect(dialog).toContainText('검수 통과')
  await page.keyboard.press('Escape')
  await expect(button).toBeFocused()
  await button.click()
  await expect(dialog).not.toContainText('두리역')
  expect([...queries,...leaks]).toEqual([])
})
test('챗봇에서 좌표 포함 파일을 검수하고 요청할 때만 저장한 지도 번호로 찾는다',async({page})=>{
  let roads=0
  page.on('request',r=>{if(r.url().includes('/roads/'))roads++})
  await page.setViewportSize({width:320,height:660})
  const {dialog,open,map,queries,leaks}=await review(page,true)
  await open(file())
  await expect(dialog).toContainText('검수 통과')
  const pins=dialog.locator('.maplibregl-marker')
  await expect(pins).toHaveCount(0)
  await map.click()
  await expect(pins).toHaveCount(3)
  await expect(dialog.getByRole('button',{name:'출발지 2번 <출발역>'})).toBeVisible()
  const first=dialog.getByRole('button',{name:'목적지 3번 두리역',exact:true})
  const bounds=await dialog.evaluate(d=>{
    const view=d.querySelector('.maplibregl-map')!.getBoundingClientRect()
    const head=d.querySelector('h2')!.getBoundingClientRect()
    return view.top>=head.bottom&&view.height>=160&&view.width<=d.clientWidth
  })
  expect(bounds).toBe(true)
  await first.click()
  await expect(first).toHaveAttribute('aria-pressed','true')
  await expect(dialog.getByRole('button',{name:'출발지 2번 <출발역>'})).toHaveAttribute('tabindex','-1')
  await dialog.getByRole('button',{name:'전체 보기'}).click()
  await expect(dialog.getByRole('button',{name:'출발지 2번 <출발역>'})).toHaveAttribute('tabindex','0')
  await first.click()
  await expect(dialog).toContainText('129.076')
  expect(await dialog.evaluate(d=>d.scrollWidth-d.clientWidth)).toBeLessThan(2)
  await open(duplicate())
  await expect(dialog).toContainText('지도 번호 3번 중복')
  await expect(pins).toHaveCount(0)
  await expect(dialog.getByRole('list',{name:'검수 오류'})).toBeVisible()
  await expect(map).toHaveCount(0)
  expect([...queries,...leaks]).toEqual([])
  expect(roads).toBe(0)
})

test('320px에서 전국을 맞춰도 브이월드에 축척 6 미만의 배경지도를 요청하지 않는다',async({page})=>{
  await page.setViewportSize({width:320,height:660})
  const {dialog,open,map}=await review(page,true)
  const far={...b,lon:126.5,lat:33.5}
  const bytes=distanceWorkbook({start,startIndex:0,coordinates:true,sort:'direct',ascending:true,
    rows:[{index:1,place:far,direct:direct(far),reason:'미연결'}]})
  const levels:number[]=[]
  page.on('request',r=>{
    const z=new URL(r.url()).pathname.match(/\/Base\/(\d+)\//)
    if(z)levels.push(Number(z[1]))
  })
  await open(bytes)
  await map.click()
  await expect.poll(()=>levels.some(n=>n<=6)).toBe(true)
  expect(Math.min(...levels)).toBe(6)
  const pins=dialog.locator('.maplibregl-marker')
  await expect(pins).toHaveCount(2)
  await expect.poll(()=>dialog.evaluate(d=>{
    const area=d.querySelector('.maplibregl-map')!.getBoundingClientRect()
    return Array.from(d.querySelectorAll('.maplibregl-marker')).every(e=>{
      const box=e.getBoundingClientRect()
      return box.left>=area.left&&box.right<=area.right&&box.top>=area.top&&box.bottom<=area.bottom
    })
  })).toBe(true)
  await dialog.locator('tbody button').click()
  await expect.poll(()=>levels.some(n=>n>=16)).toBe(true)
  await dialog.getByRole('button',{name:'전체 보기'}).click()
  await expect(dialog).not.toContainText('배경지도를 불러오지 못했습니다.')
})

async function changes(coordinates:boolean){
  const baseline=await readDistanceBook(file())
  return changeWorkbook({baseline,start,startIndex:1,coordinates,sort:'road',ascending:false,filter:'감소',rows:[
    {place:b,index:2,direct:direct(b),path:{meters:387987.5,startGap:0,endGap:35}},
    {place:a,index:0,direct:direct(a),reason:'도로를 찾지 못했습니다'}
  ]})
}

test('변화표를 자동으로 구분해 검수하고 원본으로 파일을 바꿀 때만 복원을 허용한다',async({page})=>{
  const {open,dialog,map,queries,leaks}=await review(page)
  const restore=dialog.getByRole('button',{name:'관심 장소 복원'})
  const result=dialog.getByRole('table',{name:'거리 변화표 검수 결과'})
  await open(file())
  await expect(restore).toBeVisible()
  await open(await changes(true),'일반이름.xlsx')
  await expect(result).toBeVisible()
  await expect(dialog).toContainText('검수 통과')
  await expect(dialog).toContainText('변화 유형 감소')
  await expect(dialog).toContainText('전체 2곳')
  await expect(dialog).toContainText('좌표 포함')
  await expect(result.locator('tbody tr')).toHaveCount(1)
  await expect(result).toContainText('3번 · 두리역')
  await expect(result).toContainText('−12.5')
  await expect(dialog).not.toContainText('누락')
  await expect(restore).toHaveCount(0)
  await expect(map).toHaveCount(0)
  await open(edit(await changes(false),xml=>xml.replace('<v>-12.5</v>','<v>-12.51</v>')))
  await expect(dialog.getByRole('list',{name:'검수 오류'})).toContainText('2행 · 증감')
  const row=result.locator('tbody tr')
  await expect(row).toHaveAttribute('aria-invalid','true')
  await expect(row).toContainText('확인')
  await expect(row).toContainText('−12.51')
  await expect(dialog).toContainText('좌표 미포함')
  await open(file(),'변화표.xlsx')
  await expect(result).toHaveCount(0)
  await expect(dialog.getByRole('list',{name:'검수 오류'})).toHaveCount(0)
  await expect(restore).toBeVisible()
  expect([...queries,...leaks]).toEqual([])
})

test('대화의 변화표 검수는 모바일에서 파일만 읽고 수식이 있는 파일로 바꾸면 결과를 비운다',async({page})=>{
  const {open,dialog,queries,leaks}=await review(page,true)
  let roads=0
  page.on('request',r=>{if(r.url().includes('/roads/'))roads++})
  const bytes=await changes(false)
  await open(bytes)
  const table=dialog.getByRole('table',{name:'거리 변화표 검수 결과'})
  await expect(table).toBeVisible()
  for(const width of [320,390,560,768,1440]){
    await page.setViewportSize({width,height:670})
    for(const section of [dialog,dialog.locator('.scroll-table')]){
      expect(await section.evaluate(d=>d.scrollWidth-d.clientWidth),'폭 '+width).toBeLessThan(2)
    }
  }
  await open(edit(bytes,xml=>xml.replace('<v>-12.5</v>','<f>1</f><v>-12.5</v>')))
  await expect(dialog.getByRole('alert')).toBeVisible()
  await expect(table).toHaveCount(0)
  await open(bytes)
  await expect(table).toBeVisible()
  expect([...queries,...leaks]).toEqual([])
  expect(roads).toBe(0)
})

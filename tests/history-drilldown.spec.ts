import {test,expect,type Locator,type Page} from '@playwright/test'
import {strFromU8,strToU8,unzipSync,zipSync} from 'fflate'
import init from 'sql.js'
import {feature,shape} from '../src/core/geo'
import {comparisonWorkbook} from '../src/features/analysis/bandSelection'
import {geoPackage} from '../src/features/snap/gpkgExport'

// 원본 행 순서와 도형 순서를 다르게 두어, 지도 이동에 행 번호를 잘못 쓰면 실패한다.
const order=[18,3,14,11,2,5,10,12]
const rows=[...order].sort((a,b)=>a-b).map(row=>({row,area:8,overlap:4}))
const group={slot:0,field:'지목',value:'대',kind:'문자',from:2,to:4,all:false,rows,count:8,overlap:32}
const file=(name:string,bytes:Uint8Array)=>({name,mimeType:'application/octet-stream',buffer:Buffer.from(bytes)})

async function parcels(){
  const features=order.map((row,i)=>{
    const x=200000+i*10,y=600000
    const geometry=shape({type:'Polygon',coordinates:[[[x,y],[x+2,y],[x+2,y+4],[x,y+4],[x,y]]]})
    return feature(geometry,{group_no:1,row_b:row,source_m2:8,area_m2:8,overlap_m2:4,ratio_pct:50,from_m:2,to_m:4})
  })
  return file('순서가 다른 필지.gpkg',geoPackage(await init(),features,5186))
}

// 비교표의 원본 행(B열) 또는 필지 면적(C열)만 변경하고 요약과 교차 비율은 그대로 둔다.
function book(edits:Record<string,number>={}){
  const parts=unzipSync(comparisonWorkbook({groups:[group],count:8,overlap:32}))
  const key='xl/worksheets/sheet2.xml'
  const xml=strFromU8(parts[key]).replace(/(<c r="([BC]\d+)"[^>]*><v>)[^<]+/g,
    (cell,prefix,address)=>address in edits?prefix+edits[address]:cell)
  parts[key]=strToU8(xml)
  return file('비교표.xlsx',zipSync(parts))
}

const button=(scope:Page|Locator,name:string)=>scope.getByRole('button',{name,exact:true})
async function history(page:Page,base:ReturnType<typeof book>,status:string,revisions:ReturnType<typeof book>[]){
  const errors:string[]=[]
  page.on('pageerror',e=>errors.push(e.name))
  await page.goto('./#snap')
  await button(page,'예제').click()
  await expect(page.locator('.map')).toHaveAttribute('data-ready','true')
  await page.getByLabel('경계 파일').setInputFiles([await parcels(),base])
  const panel=page.getByRole('region',{name:'저장 그룹 복원'})
  await expect(panel).toContainText(status,{timeout:15000})
  const summary=panel.locator('details[aria-label="수정 이력"] summary')
  for(const [index,revision] of revisions.entries()){
    await panel.getByLabel('수정본 엑셀 파일').setInputFiles(revision)
    await expect(summary).toContainText('수정 이력 '+(index+1)+'회')
  }
  await summary.click()
  await button(panel,'필지별 보기').click()
  const tracks=panel.getByRole('region',{name:'필지별 오류 이력'})
  const drill=(name:string)=>tracks.getByRole('region',{name:name+' 해당 필지',exact:true})
  const detail=(round:number)=>tracks.getByRole('group',{name:round+'차 변화 상세',exact:true})
  const expand=(round:number)=>tracks.getByRole('button',{name:new RegExp('^'+round+'차 변화 상세 ')})
  return {panel,tracks,drill,detail,expand,errors}
}

test('조회 조건을 유지한 채 회차별 필지를 5개씩 찾고 원본 행에 맞는 도형으로 이동한다',async({page})=>{
  // 3행은 1차에 해결되고 2차에 재발한다. 나머지 7개는 계속 면적이 다르다.
  const all={C2:9,C3:9,C4:9,C5:9,C6:9,C7:9,C8:9,C9:9}
  const {tracks,drill,detail,expand,errors}=await history(page,book(all),'불일치 8건',[book({...all,C3:8}),book(all)])
  await button(tracks,'조회 결과 전체 선택').click()
  const search=tracks.getByLabel('원본 행 찾기'),again=tracks.getByLabel('재발만')
  await search.fill('3')
  await again.check()
  await expect(tracks).toContainText('조회 결과 1개')
  await button(tracks,'엑셀 미리보기').press('Enter')
  await expand(2).press('Space')
  const persistent=button(detail(2),'2차 지속 필지 보기 7건')
  for(const state of ['신규','해결','확인 필요'])await expect(button(detail(2),'2차 '+state+' 필지 보기 0건')).toBeDisabled()
  await persistent.press('Enter')
  const list=drill('2차 지속')
  const moves=list.getByRole('button',{name:/지도 이동$/})
  const movesFor=async(numbers:number[])=>{
    await expect(moves).toHaveCount(numbers.length)
    for(const [i,n] of numbers.entries())await expect(moves.nth(i)).toHaveAccessibleName('2차 지속 원본 '+n+'행 지도 이동')
  }
  const next=button(list,'다음 변화 항목'),previous=button(list,'이전 변화 항목')
  await movesFor([2,5,10,11,12])
  await expect(previous).toBeDisabled()
  await next.press('Space')
  await movesFor([14,18])
  await expect(next).toBeDisabled()
  await previous.press('Enter')
  await movesFor([2,5,10,11,12])
  await next.click()
  await button(list,'2차 지속 원본 18행 지도 이동').click()
  const selected=page.locator('.attributes tr[aria-current=true] input')
  await expect(selected).toHaveAttribute('aria-label','1행 선택')
  await button(page,'속성표 닫기').click()
  await expect(search).toHaveValue('3')
  await expect(again).toBeChecked()
  await expect(tracks.getByLabel('원본 3행 이력 선택')).toBeChecked()
  await expect(tracks).toContainText('선택 8개')
  await expect(expand(2)).toHaveAttribute('aria-expanded','true')
  await movesFor([14,18])
  await button(list,'목록 닫기').press('Enter')
  await expect(list).toHaveCount(0)
  await button(detail(2),'2차 재발 필지 보기 1건').click()
  await button(drill('2차 재발'),'2차 재발 원본 3행 지도 이동').click()
  await expect(selected).toHaveAttribute('aria-label','2행 선택')
  await button(page,'속성표 닫기').click()
  await expand(1).click()
  await expect(drill('2차 재발')).toHaveCount(0)
  await button(detail(1),'1차 해결 필지 보기 1건').click()
  await expect(button(drill('1차 해결'),'1차 해결 원본 3행 지도 이동')).toBeVisible()
  expect(errors).toEqual([])
})

test('도형 없는 항목은 지도 이동을 제공하지 않고 선택을 바꾸면 첫 페이지로 돌아가거나 빈 목록을 닫는다',async({page})=>{
  // 엑셀에만 있는 6건과 원본 행 번호가 잘못된 1건을 따로 확인한다.
  const changed=book({B2:103,B3:98,B4:100,B5:101,B6:99,B7:102,B8:0})
  const {panel,tracks,drill,detail,expand,errors}=await history(page,book(),'8필지 일치',[changed])
  const missing=tracks.getByLabel('도형 없음만')
  await missing.check()
  await expect(tracks).toContainText('조회 결과 7개')
  await button(tracks,'조회 결과 전체 선택').click()
  await button(tracks,'엑셀 미리보기').click()
  await expand(1).click()
  await button(detail(1),'1차 신규 필지 보기 6건').click()
  const list=drill('1차 신규')
  await expect(list).toContainText(/원본 98행.*원본 99행.*원본 100행.*원본 101행.*원본 102행/s)
  await expect(list).toContainText('도형 없음')
  await expect(list.getByRole('button',{name:/지도 이동/})).toHaveCount(0)
  await button(list,'다음 변화 항목').click()
  await expect(list).toContainText('원본 103행')
  await page.setViewportSize({width:320,height:760})
  if(!await page.locator('.side').isVisible())await button(page,'작업 패널 열기 또는 닫기').click()
  await tracks.getByLabel('원본 98행 이력 선택').uncheck()
  await expect(button(detail(1),'1차 신규 필지 보기 5건')).toBeEnabled()
  await expect(list).toContainText(/원본 99행.*원본 103행/s)
  await expect(list).not.toContainText('원본 98행')
  expect(await panel.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2)
  await button(detail(1),'1차 확인 필요 필지 보기 1건').press('Space')
  const unknown=drill('1차 확인 필요')
  await expect(list).toHaveCount(0)
  await expect(unknown).toContainText('원본 행 번호 오류')
  await expect(unknown).toContainText('도형 없음')
  await expect(unknown.getByRole('button',{name:/지도 이동/})).toHaveCount(0)
  await button(tracks,'다음 필지 이력').click()
  await tracks.getByRole('checkbox',{name:/원본 행 번호 오류/}).uncheck()
  await expect(unknown).toHaveCount(0)
  await expect(button(detail(1),'1차 확인 필요 필지 보기 0건')).toBeDisabled()
  await expect(missing).toBeChecked()
  await expect(tracks).toContainText('선택 5개')
  await button(tracks,'전체 선택 해제').click()
  await expect(detail(1)).toHaveCount(0)
  expect(errors).toEqual([])
})

test('작은 화면에서 지도를 보고 돌아와도 선택과 회차별 목록 위치를 유지한다',async({page})=>{
  const edits={C2:9,C3:9,C4:9,C5:9,C6:9,C7:9,C8:9,C9:9}
  const {tracks,drill,detail,expand,errors}=await history(page,book(),'8필지 일치',[book(edits)])
  await button(tracks,'조회 결과 전체 선택').click()
  const search=tracks.getByLabel('원본 행 찾기')
  await search.fill('3')
  await button(tracks,'엑셀 미리보기').click()
  await expand(1).click()
  const toggle=button(detail(1),'1차 신규 필지 보기 8건')
  await toggle.press('Space')
  const list=drill('1차 신규')
  await expect(list).toBeFocused()
  await page.setViewportSize({width:320,height:740})
  const side=page.locator('.side')
  const panel=button(page,'작업 패널 열기 또는 닫기')
  if(!await side.isVisible())await panel.click()
  await expect(list.getByRole('listitem')).toHaveCount(5)
  expect(await list.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2)
  await button(list,'다음 변화 항목').click()
  const target=button(list,'1차 신규 원본 18행 지도 이동')
  await target.click()
  await expect(side).toBeHidden()
  await expect(page.locator('.attributes tr[aria-current=true] input')).toHaveAttribute('aria-label','1행 선택')
  await button(page,'속성표 닫기').click()
  await panel.click()
  await expect(search).toHaveValue('3')
  await expect(tracks).toContainText('선택 8개')
  await expect(toggle).toHaveAttribute('aria-expanded','true')
  await expect(target).toBeVisible()
  await expect(list.getByRole('listitem')).toHaveCount(3)
  await target.press('Escape')
  await expect(list).toHaveCount(0)
  await expect(toggle).toBeFocused()
  expect(errors).toEqual([])
})

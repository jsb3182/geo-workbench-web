import {test,expect,type Page} from '@playwright/test'
import {strFromU8,strToU8,unzipSync,zipSync} from 'fflate'
import {setup} from './compareFixture'
import {straight} from '../src/features/chat/spatial'
import {distanceWorkbook} from '../src/features/map/distanceWorkbook'
import {readDistanceBook} from '../src/features/map/distanceReader'
import {changeWorkbook} from '../src/features/map/changeWorkbook'
import {readChangeBook} from '../src/features/map/changeReader'

async function files(){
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
  return {previous,current,changes,omitted}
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

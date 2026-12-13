import {test,expect,type Page} from '@playwright/test'
import init from 'sql.js'
import {readFile} from 'node:fs/promises'

const box=(x:number)=>({type:'Polygon',coordinates:[[[x,600000],[x,600010],[x+10,600010],[x+10,600000],[x,600000]]]})
const file=(name:string,x:number)=>({name:name+'.geojson',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({
  type:'FeatureCollection',crs:{properties:{name:'EPSG:5186'}},
  features:[{type:'Feature',geometry:null,properties:{구역:'빈 행'}},
    ...[x,x+40].map((left,i)=>({type:'Feature',id:String(i+100),geometry:box(left),
      properties:{구역:name+(i?'서쪽':'중앙'),코드:51+i,메모:'<b>개인속성</b>'}}))]
}))})
async function enter(page:Page){
  await page.goto('./#snap')
  await expect(page.locator('.map')).toHaveAttribute('data-ready','true')
  await page.getByLabel('경계 파일').setInputFiles([file('기준',200000),file('대상',200010.03)])
  await expect(page.getByText('2 / 8',{exact:true})).toBeVisible()
}
const button=(page:Page,name:string)=>page.getByRole('button',{name,exact:true})
test('표시 순서·투명도·숨김을 변경해도 검사 기준과 이력을 유지한다',async({page})=>{
  await enter(page)
  const anchor=page.getByRole('combobox',{name:'기준 레이어',exact:true})
  await anchor.selectOption('0')
  await button(page,'대상.geojson 위로').click()
  await expect(page.locator('.layer').first()).toContainText('대상.geojson')
  await button(page,'기준.geojson 표시').click()
  await expect(button(page,'기준.geojson 표시')).toHaveAttribute('aria-pressed','false')
  await page.getByLabel('대상.geojson 투명도').fill('65')
  await expect(anchor).toHaveValue('0')
  await button(page,'검사 시작').click()
  await expect(page.locator('.issue').first()).toContainText('대상.geojson ID 100 / 기준.geojson ID 100')
  await button(page,'이 경계 보정').click()
  await expect(button(page,'실행 취소')).toBeEnabled()
  await button(page,'기준.geojson 위로').click()
  await button(page,'기준.geojson 표시').click()
  await expect(page.getByLabel('대상.geojson 투명도')).toHaveValue('65')
  await button(page,'실행 취소').click()
  await expect(anchor).toHaveValue('0')
  await expect(page.locator('.issue').first()).toContainText('0.030 m')
  await button(page,'기준.geojson 삭제').click()
  await expect(page.getByLabel('대상.geojson 투명도')).toHaveValue('65')
})

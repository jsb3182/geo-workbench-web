import {test,expect} from '@playwright/test'
import {readFile} from 'node:fs/promises'
import Papa from 'papaparse'

test('합성 지형은 장소 조회 없이 조건을 비교하고 현재 격자와 전체 시계열을 기기에 저장한다',async({page})=>{
  test.setTimeout(75000)
  const errors:string[]=[]
  await page.emulateMedia({reducedMotion:'reduce'})
  page.on('pageerror',e=>errors.push(e.name))
  page.on('request',r=>{
    const url=new URL(r.url())
    if(r.method()!=='GET'||url.hostname.endsWith('vworld.kr')||url.pathname==='/map-config')errors.push(r.method())
  })
  await page.goto('./#flood')
  const click=(name:string)=>page.getByRole('button',{name,exact:true}).click()
  await click('합성 지형으로 연습')
  const stage=page.getByRole('region',{name:'지형 침수 시뮬레이션'})
  const slider=stage.getByLabel('침수 경과 시간')
  await expect(slider).toBeEnabled({timeout:15000})
  await click('비교 조건 추가')
  await expect(slider).toHaveCount(0)
  await expect(stage.getByRole('button',{name:'결과 저장'})).toBeDisabled()
  await stage.getByLabel('B 강우 강도').selectOption('0')
  await stage.getByLabel('B 지속 시간').selectOption('120')
  await click('두 조건 계산')
  await expect(slider).toHaveAttribute('max','90',{timeout:15000})
  await slider.fill('30')
  await expect(stage.getByTestId('wet')).not.toHaveText('0 m²')
  await click('비교 B 지도')
  await expect(stage.getByTestId('wet')).toHaveText('0 m²')
  await expect(slider).toHaveValue('30')
  await click('기준 A 지도')
  await click('결과 저장')
  const csv=page.waitForEvent('download')
  await click('전체 시간 CSV')
  const file=await csv
  const rows=Papa.parse<string[]>(await readFile(await file.path(),'utf8')).data
  expect(rows).toHaveLength(92)
  expect(Number(rows[31][1])).toBeGreaterThan(0)
  expect(Number(rows[31][3])).toBe(-Number(rows[31][1]))
  await click('결과 저장')
  const gpkg=page.waitForEvent('download')
  await click('현재 격자 GeoPackage')
  const grid=await gpkg
  expect(grid.suggestedFilename()).toContain('60min')
  expect((await readFile(await grid.path())).subarray(0,15).toString()).toBe('SQLite format 3')
  for(const [width,height] of [[320,640],[780,360],[360,740]]){
    await page.setViewportSize({width,height})
    expect(await stage.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThan(2)
    expect(await stage.locator('.world').evaluate(e=>e.clientHeight)).toBeGreaterThan(180)
  }
  await click('강우 조건')
  await expect(stage.getByLabel('B 지속 시간')).toBeVisible()
  expect(await stage.locator('.settings-box').evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThan(2)
  await click('비교 조건 삭제')
  await expect(slider).toHaveCount(0)
  await click('다시 계산')
  await expect(slider).toHaveAttribute('max','60',{timeout:15000})
  await expect(stage.getByRole('button',{name:'비교 B 지도'})).toHaveCount(0)
  expect(errors).toEqual([])
})

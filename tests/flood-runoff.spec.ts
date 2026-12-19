import {test,expect} from '@playwright/test'
import Papa from 'papaparse'
import init from 'sql.js'
import {calculate,simulate,spacing} from '../src/features/flood/floodModel'
import {floodCSV,floodPackage,timingCSV} from '../src/features/flood/floodExport'
import {practiceDistrict} from '../src/features/flood/floodPractice'

const flat={size:4,ground:new Float64Array(16),blocked:new Uint8Array(16)}
const base={rain:80,duration:60,loss:10}
const porous={...base,pervious:100}

test('호튼 곡선의 한 시간 적분과 배수를 분리하고 비가 그친 뒤에도 남은 물을 침투시킨다',()=>{
  const {frames}=simulate(flat,porous)
  const mm=5+35*(1-Math.exp(-3))/3
  expect(frames[0].infiltrated).toBe(0)
  expect(frames[30].infiltrated).toBeCloseTo(mm*16*spacing**2/1000,8)
  expect(frames[30].max).toBeCloseTo((80-10-mm)/1000,8)
  expect(frames[60].infiltrated).toBeGreaterThan(frames[30].infiltrated!)
  expect(frames[60].infiltrated).toBeLessThan(2*frames[30].infiltrated!)
  expect(simulate(flat,{...base,pervious:0}).frames.map(f=>f.max)).toEqual(simulate(flat,base).frames.map(f=>f.max))
})

test('투수 면적은 지붕을 제외하고 계산하며 강우량과 침투·배수·유출·잔류량이 일치한다',()=>{
  const field={...flat,blocked:flat.blocked.slice()}
  field.blocked[5]=1
  const closed=simulate(field,{...base,pervious:50})
  const expected=simulate(flat,porous).frames[30].infiltrated!*15/16/2
  expect(closed.frames[30].infiltrated).toBeCloseTo(expected,8)
  const open=simulate({...field,ground:Float64Array.from(flat.ground,(_,i)=>i%4)},porous)
  const final=open.frames.at(-1)!
  const water=final.depth.reduce((a,v)=>a+v,0)*spacing**2
  expect(open.outflow).toBeGreaterThan(0)
  expect(water+open.removed+open.outflow+final.infiltrated!).toBeCloseTo(.08*16*spacing**2,5)
  for(const rain of [0,2]){
    const r=simulate(flat,{...porous,rain})
    expect(r.frames.every(f=>f.depth.every(h=>h===0))).toBe(true)
    expect(r.frames.at(-1)!.infiltrated).toBeCloseTo(rain*16*spacing**2/1000,8)
  }
})

test('투수 면적 범위 오류와 서로 다른 배수 해석이 섞인 비교를 거부한다',()=>{
  for(const pervious of [-1,101,Infinity,NaN,null,'50']){
    expect(()=>simulate(flat,{...base,pervious:pervious as number})).toThrow()
  }
  expect(()=>calculate(flat,base,porous)).toThrow()
  expect(()=>calculate(flat,porous,base)).toThrow()
})

test('호튼 조건과 누적 침투량을 시간표·구간별 CSV와 합성 공간 자료에 보전한다',async()=>{
  const d=practiceDistrict(),time='2026-12-16T00:00:00.000Z'
  const run=calculate(d.field,{...base,pervious:20},{...base,pervious:80})
  const csv=floodCSV(run,d.source,time)
  const rows=Papa.parse<string[]>(csv).data
  expect(rows[0][9]).toBe('A 배수 (mm/h)')
  expect(rows[31].slice(24,28).map(Number)).toEqual([20,80,run.frames[30].infiltrated,run.comparison![30].infiltrated])
  const bands=Papa.parse<string[]>(timingCSV(run,d.source,time)).data
  expect(bands[1].slice(15,17).map(Number)).toEqual([20,run.frames.at(-1)!.infiltrated])
  expect(bands.at(-1)!.slice(15,17).map(Number)).toEqual([80,run.comparison!.at(-1)!.infiltrated])
  for(const table of [rows,bands]){
    expect(table.every(row=>row.length===table[0].length)).toBe(true)
    expect(table[1].at(-1)).toMatch(/호튼.*40.*5.*3/)
  }
  const SQL=await init()
  const db=new SQL.Database(floodPackage(SQL,d,run,30,time))
  try{
    const row=db.exec('SELECT a_pervious_pct,b_pervious_pct,a_infiltrated_m3,b_infiltrated_m3,infiltration_model FROM timeline WHERE elapsed_min=60')[0].values[0]
    expect(row.slice(0,4)).toEqual(rows[31].slice(24,28).map(Number))
    expect(row[4]).toBe(rows[31].at(-1))
    expect(db.exec('SELECT notice FROM flood_grid LIMIT 1')[0].values[0][0]).toContain('호튼')
  }finally{db.close()}
})

test('토양 침투 비교는 강우·배수를 맞추고 결과를 다시 계산하며 기본 모드로 돌아간다',async({page})=>{
  test.setTimeout(60000)
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.setViewportSize({width:390,height:844})
  const errors:string[]=[]
  page.on('pageerror',e=>errors.push(e.name))
  page.on('request',r=>{if(r.method()!=='GET'||new URL(r.url()).hostname.endsWith('vworld.kr'))errors.push(r.method())})
  await page.goto('./#flood')
  const click=(name:string)=>page.getByRole('button',{name,exact:true}).click()
  await click('합성 지형으로 연습')
  const slider=page.getByLabel('침수 경과 시간')
  await expect(slider).toBeEnabled({timeout:15000})
  await click('강우 조건')
  await page.getByLabel('강우 강도',{exact:true}).selectOption('100')
  await click('토양 침투 비교')
  await expect(page.getByLabel('B 강우 강도')).toHaveValue('100')
  await expect(page.getByLabel('A 배수',{exact:true})).toHaveValue('10')
  await expect(page.getByLabel('B 배수',{exact:true})).toHaveValue('10')
  await expect(page.getByLabel('A 투수 면적')).toHaveValue('20')
  await expect(page.getByLabel('B 투수 면적')).toHaveValue('80')
  await page.getByLabel('A 투수 면적').selectOption('0')
  await click('두 조건 계산')
  await expect(slider).toHaveValue('30',{timeout:15000})
  await expect(page.getByText(/투수 0%.*누적 침투 0.0 m³/)).toBeVisible()
  await click('비교 B 지도')
  await expect(page.getByText(/투수 80%.*누적 침투 [1-9]/)).toBeVisible()
  await slider.fill('0')
  await expect(page.getByText(/투수 80%.*누적 침투 0.0 m³/)).toBeVisible()
  await click('강우 조건')
  await page.getByLabel('B 투수 면적').selectOption('60')
  await expect(slider).toHaveCount(0)
  await expect(page.getByRole('button',{name:'결과 저장'})).toBeDisabled()
  await click('비교 조건 삭제')
  await expect(page.getByLabel('배수·침투',{exact:true})).toHaveValue('10')
  await expect(page.getByLabel('투수 면적')).toHaveCount(0)
  expect(errors).toEqual([])
})

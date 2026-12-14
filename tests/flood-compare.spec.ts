import {expect,test} from '@playwright/test'
import init from 'sql.js'
import Papa from 'papaparse'
import {calculate,wetDepth,simulate,type Basin} from '../src/floodModel'
import {practiceDistrict} from '../src/floodPractice'
import {floodCSV,floodPackage} from '../src/floodExport'

const field:Basin={size:4,ground:new Float64Array(16),blocked:new Uint8Array(16)}
const a={rain:60,duration:30,loss:10},b={rain:0,duration:120,loss:0}
const time='2026-12-14T00:00:00.000Z'

test('강우 길이가 달라도 긴 비가 그친 뒤 60분까지 같은 분을 계산하고 짧은 쪽도 계속 감수한다',()=>{
  const run=calculate(field,a,b)
  expect(run.frames).toHaveLength(91)
  expect(run.comparison).toHaveLength(91)
  expect(run.frames[15].max).toBeCloseTo(.025,6)
  expect(run.frames[45].max).toBeCloseTo(.015,6)
  expect(run.frames[90].max).toBeCloseTo(0,6)
  expect(run.comparison!.every(f=>f.area===0)).toBe(true)
  expect(calculate(field,a).frames).toHaveLength(46)
  expect(()=>calculate(field,a,{...b,loss:-1})).toThrow()
  expect(()=>simulate(field,a,1e8)).toThrow()
})
test('1cm 경계에서 재생 수심과 면적이 일치하고 조건이 같으면 전 시각이 같다',()=>{
  const c={rain:20,duration:30,loss:0}
  const run=calculate(field,c,c)
  expect(run.frames[14].area).toBe(0)
  expect(run.frames[15].area).toBe(256)
  expect(run.frames[15].depth[0]).toBe(wetDepth)
  expect(run.frames).toEqual(run.comparison)
})
test('전체 시계열 CSV는 강우·배수 조건, 경과 시각과 단위, 차이, 경고를 담고 좌표와 건물 속성은 제외한다',()=>{
  const run=calculate(field,a,b)
  const csv=floodCSV(run,'vworld',time)
  const rows=Papa.parse<string[]>(csv.trim()).data
  expect(rows).toHaveLength(92)
  expect(rows[0]).toContain('면적 차이 B-A (m²)')
  expect(rows[16].slice(0,7).map(Number)).toEqual([30,256,0,-256,2.5,0,-2.5])
  expect(rows[16].slice(7,13).map(Number)).toEqual([60,30,10,0,120,0])
  expect(csv).toContain(time)
  expect(csv).toContain('재난 예보')
  expect(csv).not.toMatch(/경도|위도|주소|좌표|건물명|token|https?:/)
  expect(Papa.parse<string[]>(floodCSV(calculate(field,a),'practice',time)).data[1][2]).toBe('')
})
test('합성 격자를 북서쪽부터 정확히 쓰고 QGIS 면적·최대 수심 및 B-A 변화량을 브라우저 결과와 일치시킨다',async()=>{
  const SQL=await init()
  const district=practiceDistrict(),run=calculate(district.field,a,b)
  const k=15
  expect(()=>floodPackage(SQL,{...district,source:'vworld'},run,k,time)).toThrow()
  expect(()=>floodPackage(SQL,district,run,99,time)).toThrow()
  const db=new SQL.Database(floodPackage(SQL,district,run,k,time))
  try{
    expect(db.exec('PRAGMA integrity_check')[0].values).toEqual([['ok']])
    expect(db.exec('PRAGMA foreign_key_check')).toEqual([])
    const [n,areaA,areaB,highA,diff,mins]=db.exec('SELECT count(*),sum(a_wet_m2),sum(b_wet_m2),max(a_cm),min(diff_cm),min(elapsed_min) FROM flood_grid')[0].values[0]
    expect(n).toBe(district.field.blocked.filter(v=>!v).length)
    expect([areaA,areaB,mins]).toEqual([run.frames[k].area,0,30])
    expect(highA).toBeCloseTo(run.frames[k].max*100,5)
    expect(diff).toBeCloseTo(-run.frames[k].max*100,5)
    expect(db.exec('SELECT count(*) FROM timeline')[0].values[0][0]).toBe(91)
    expect(db.exec("SELECT srs_id FROM gpkg_geometry_columns")[0].values[0][0]).toBe(5186)
    const row=db.exec('SELECT geom,notice FROM flood_grid ORDER BY fid LIMIT 1')[0].values[0]
    const geom=Buffer.from(row[0] as Uint8Array)
    expect([geom.readDoubleLE(21),geom.readDoubleLE(29)]).toEqual([199840,600160])
    expect(String(row[1])).toContain('합성')
  }finally{db.close()}
})

import {test,expect} from '@playwright/test'
import init from 'sql.js'
import Papa from 'papaparse'
import {calculate,wetDepth,type DepthFrame} from '../src/features/flood/floodModel'
import {floodTiming,timingBands} from '../src/features/flood/floodTiming'
import {practiceDistrict} from '../src/features/flood/floodPractice'
import {timingCSV,floodPackage} from '../src/features/flood/floodExport'

function frame(...values:number[]):DepthFrame{
  const depth=Float32Array.from(values)
  return {depth,area:depth.filter(v=>v>=wetDepth).length*16,max:Math.max(...depth)}
}

test('처음 침수, 중간 감수, 재침수, 마지막에만 관측된 칸을 구분하고 끝을 넘겨 세지 않는다',()=>{
  const frames=[
    frame(0,0,0,.01,0),frame(0,.01,0,.01,.00999),frame(0,0,0,.01,.01),
    frame(0,.02,0,.01,.01),frame(0,.02,.01,.01,0)
  ]
  const t=floodTiming(frames)
  expect(t.minutes).toBe(8)
  expect([...t.first]).toEqual([-1,2,8,0,4])
  expect([...t.duration]).toEqual([0,4,0,8,4])
  expect([...t.events]).toEqual([0,2,1,1,1])
  expect([...t.endWet]).toEqual([0,1,1,1,0])
  const band=timingBands(t,'duration')
  expect(band.areas).toEqual([64,0,0,0,0])
  expect(band.endAreas).toEqual([48,0,0,0,0])
  expect([...band.cells]).toEqual([-1,0,0,0,0])
  expect(()=>floodTiming([])).toThrow()
  expect(()=>floodTiming([frames[0],frame(0)])).toThrow()
})

test('10·30·60·120분 경계를 지키고 전체와 종료 시점 면적은 격자 합계와 일치한다',()=>{
  const starts=[0,8,10,28,30,58,60,118,120,180,182]
  const frames=Array.from({length:91},(_,i)=>frame(...starts.map(v=>i*2>=v ? .01 : 0)))
  const t=floodTiming(frames)
  expect(timingBands(t,'first').areas).toEqual([32,32,32,32,32])
  expect([...timingBands(t,'first').cells]).toEqual([0,0,1,1,2,2,3,3,4,4,-1])
  expect(t.duration[9]).toBe(0)
  expect(t.events[9]).toBe(1)
  expect(t.duration[0]).toBe(180)
  expect([...timingBands(t,'duration').cells]).toEqual([4,4,4,4,4,4,4,3,3,0,-1])
})

test('합성 격자의 두 조건에서 누적 면적·시간과 2분 간격 시간표의 적분이 일치한다',async()=>{
  const district=practiceDistrict()
  const result=calculate(district.field,{rain:200,duration:30,loss:0},{rain:80,duration:120,loss:20})
  const pair=[result.frames,result.comparison!]
  const timings=pair.map(frames=>floodTiming(frames))
  timings.forEach((timing,i)=>{
    const frames=pair[i]
    expect(timing.duration.reduce((n,v)=>n+v*16,0)).toBe(frames.slice(0,-1).reduce((s,v)=>s+v.area*2,0))
    expect(timing.endWet.reduce((n,v)=>n+v*16,0)).toBe(frames[90].area)
    expect(timing.first.every((v,k)=>!district.field.blocked[k]||v===-1)).toBe(true)
  })
  const SQL=await init()
  const time='2026-12-14T00:00:00.000Z'
  const db=new SQL.Database(floodPackage(SQL,district,result,18,time))
  try{
    const cells=db.exec('SELECT fid,a_first_min,a_wet_min,a_events,a_end_wet,b_first_min,b_wet_min,b_events,b_end_wet FROM flood_grid')[0].values
    expect(cells).toHaveLength(5260)
    expect(cells.every(([id,...values])=>{
      const k=Number(id)-1
      return timings.flatMap(t=>[t.first[k]<0?null:t.first[k],t.duration[k],t.events[k],t.endWet[k]]).every((v,j)=>v===values[j])
    })).toBe(true)
  }finally{db.close()}
  const csv=timingCSV(result,'vworld',time)
  const rows=Papa.parse<string[]>(csv.trim()).data
  expect(rows).toHaveLength(21)
  expect(rows[0].slice(0,5)).toEqual(['조건','지도','구간 (분)','침수 면적 (m²)','종료 시 침수 면적 (m²)'])
  expect(rows[1][0]).toBe('A')
  expect(rows[11][0]).toBe('B')
  expect(rows.slice(1,6).map(x=>Number(x[3]))).toEqual(timingBands(timings[0],'first').areas)
  expect(csv).not.toMatch(/경도|위도|주소|좌표|건물명|token|https?:/i)
  expect(csv).toContain('재난 예보')
})

test('무강우에서는 침수 면적이 없고 계산하지 않은 B의 시간 속성은 비어 있다',async()=>{
  const district=practiceDistrict()
  const run=calculate(district.field,{rain:0,duration:30,loss:0})
  const time='2026-12-14T00:00:00.000Z'
  const rows=Papa.parse<string[]>(timingCSV(run,'practice',time).trim()).data
  expect(rows).toHaveLength(11)
  expect(rows.slice(1).every(x=>x[0]==='A'&&x[3]==='0'&&x[4]==='0')).toBe(true)
  const SQL=await init()
  const db=new SQL.Database(floodPackage(SQL,district,run,0,time))
  try{
    expect(db.exec('SELECT DISTINCT a_first_min,a_wet_min,a_events,a_end_wet,b_first_min,b_wet_min,b_events,b_end_wet FROM flood_grid')[0].values)
      .toEqual([[null,0,0,0,null,null,null,null]])
  }finally{db.close()}
})

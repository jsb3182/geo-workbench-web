import {test,expect} from '@playwright/test'
import {wetDepth} from '../src/features/flood/floodModel'
import {storm,waterChange,roadRisk,firstContact} from '../src/features/site/water'
import {calculateSite} from '../src/features/site/calculate'
import {defaults,type Location} from '../src/features/site/siteSource'
import {interpret} from '../src/features/site/ask'

test('78·82 같은 강우에서 건물 점유와 표고 누락을 제외하고 새 침수와 해소를 구별한다',()=>{
  const mask=new Uint8Array([0,0,0,0,1,0,0])
  const a=new Float32Array([0,.02,wetDepth,0,0,.03,0]),b=new Float32Array([wetDepth,0,.02,0,.02,0,NaN])
  const v=waterChange(a,b,mask,new Uint8Array([0,0,0,0,0,2,0]))
  expect([...v.values]).toEqual([1,2,3,0,4,4,4])
  expect(v.areas).toEqual([16,16,16,16,48])
  expect(()=>waterChange(a,b.slice(1),mask,mask)).toThrow()
})
test('78·82 물수지와 30분 강우 종료 뒤 60분, 불투수율 변화 및 동일안 불변성',()=>{
  const grid={n:80,d:4,z:new Float64Array(6400).fill(22)},condition={rain:30,duration:30,loss:0}
  const a=storm(grid,condition,0),b=storm(grid,condition,100)
  expect(a.frames).toHaveLength(46)
  expect(a.frames[15].area).toBeLessThan(b.frames[15].area)
  expect(a.frames[15].max).toBeLessThan(b.frames[15].max)
  for(const plan of [a,b]){
    expect(Math.abs(plan.residual)).toBeLessThan(.02)
    expect(plan.input).toBeCloseTo(1536)
    expect(plan.frames.at(-1)!.max).toBeLessThanOrEqual(plan.frames[15].max)
  }
  const diff=waterChange(a.frames[15].depth,b.frames[15].depth,a.blocked,b.blocked)
  expect(diff.areas.reduce((u,v)=>u+v)).toBe(102400)
  expect(diff.areas[1]).toBeGreaterThan(0)
  expect(waterChange(b.frames[15].depth,b.frames[15].depth,b.blocked,b.blocked).areas.slice(1,3)).toEqual([0,0])
})
test('79·83 미확인 도로·범위 밖·결측·건물의 구간 보류 사유와 최초 시각',()=>{
  const grid={n:4,d:4,z:new Float64Array(16).fill(10),owner:new Int32Array(16).fill(-1)}
  grid.z[8]=NaN;grid.owner[9]=0
  const depth=new Float32Array(16)
  depth[10]=wetDepth
  const r=roadRisk(grid,[{line:[[-12,1],[12,1]],ground:true},{line:[[-4,3],[4,3]],ground:false}],depth)
  expect(r.wet).toBeCloseTo(4)
  expect(r.dry).toBeCloseTo(4)
  expect(r.unknown).toBeCloseTo(24)
  expect(r.perRoad[0].reasons).toEqual({'범위 밖':8,'표고 결측':4,'건물':4})
  expect(r.perRoad[1].reasons).toEqual({'지상 미확인':8})
  const dry={...r.perRoad[0],wet:0,dry:8}
  expect(firstContact([dry,r.perRoad[0]])).toBe('2분')
  expect(firstContact([dry])).toContain('보류')
  expect(firstContact([{...dry,unknown:0}])).toContain('없음')
})
test('74~78 지도 직접 조작과 확인한 질문 조건에 같은 지도·시계열·경로가 나온다',async()=>{
  const grid={n:80,d:4,z:new Float64Array(6400).fill(31)}
  const site:Location={at:[127.125,37.625],grid,blocks:[],kind:'terrain',built:'2026-12-19',source:'시험',version:'v'}
  const a=defaults(grid)
  a.roads=[{ground:true,line:[[-50,-50],[50,-50]]}]
  a.plan[1].line=[[16,12],[40,12],[40,40],[16,40]]
  const b=structuredClone(a)
  a.rain=70;a.minute=930;a.plan[1].height=15
  b.plan[1].height=(await interpret('높이를 15m로 맞춰',18,true)).height!
  b.minute=(await interpret('오후 세 시 반 그늘',15,true)).minute!
  b.rain=(await interpret('시간당 70mm 가상 강우',15,true)).rain!
  expect(b).toEqual(a)
  const x=calculateSite(site,a),y=calculateSite(site,b)
  expect(Buffer.from(x.changes)).toEqual(Buffer.from(y.changes))
  for(const k of ['a','b'] as const){
    expect(x[k].day).toEqual(y[k].day)
    expect(x[k].road).toEqual(y[k].road)
    expect(Buffer.from(x[k].lights)).toEqual(Buffer.from(y[k].lights))
    for(const [i,f] of x[k].water!.frames.entries())
      expect(Buffer.from(f.depth.buffer).equals(Buffer.from(y[k].water!.frames[i].depth.buffer))).toBe(true)
  }
})

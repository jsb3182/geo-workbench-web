import {test,expect} from '@playwright/test'
import {basin,simulate,terrainPoints,side,spacing,type Basin} from '../src/features/flood/floodModel'
import {xy,type XY} from '../src/core/geo'
import type {Building} from '../src/features/street/streetData'

const square=(dist:number):XY[]=>[[-dist,-dist],[dist,-dist],[dist,dist],[-dist,dist]]
const rule={rain:60,duration:60,loss:0}
const flat=(n=6):Basin=>({size:n,ground:new Float64Array(n*n),blocked:new Uint8Array(n*n)})
test('동서남북 지점에서 4m 격자가 건물과 같은 중심과 좌표계를 사용한다',()=>{
  for(const center of [[126.98,37.56],[129.16,35.16],[130.9,37.48],[126.52,33.5]] as XY[]){
    const pts=terrainPoints(center)
    expect(pts.length).toBe((side+1)**2)
    const [e,n]=xy(center,4326,5186),[a,b]=xy(pts[0],4326,5186)
    expect(a-e).toBeCloseTo(-160,2)
    expect(b-n).toBeCloseTo(160,2)
    expect(xy(pts.at(-1)!,4326,5186)[0]-a).toBeCloseTo(side*spacing,2)
  }
  expect(()=>terrainPoints([0,0])).toThrow()
})
test('외곽과 안뜰, 층수 미등록 건물을 구분하고 누락된 지형을 차단한다',()=>{
  const heights=Float64Array.from({length:(side+1)**2},(_,i)=>i%81)
  const wall:Building={rings:[square(24),square(8)],name:'',height:null,floors:null}
  const b=basin(heights,[wall])
  expect(b.blocked.reduce((a,v)=>a+v,0)).toBe(12*12-4*4)
  expect(b.blocked[40*side+40]).toBe(0)
  expect(b.ground[0]).toBe(.5)
  expect(()=>basin(heights.slice(1),[])).toThrow()
  heights[3]=NaN
  expect(()=>basin(heights,[])).toThrow()
})
test('닫힌 평지의 물수지, 무강우, 감수와 잘못된 조건을 확인한다',()=>{
  const field=flat()
  const r=simulate(field,rule)
  expect(r.frames.length).toBe(61)
  expect(r.frames[0].max).toBe(0)
  expect(r.frames[30].max).toBeCloseTo(.06,5)
  expect(r.frames.at(-1)!.depth[1]).toBeCloseTo(.06,5)
  expect(r.frames[30].area).toBe(36*16)
  const drain=simulate(field,{...rule,loss:40}).frames
  expect(drain[30].max).toBeCloseTo(.02,5)
  expect(drain.at(-1)!.max).toBe(0)
  expect(simulate(field,{...rule,rain:0}).frames.every(f=>!f.max)).toBe(true)
  for(const rain of [-1,NaN,Infinity,201])expect(()=>simulate(field,{...rule,rain})).toThrow()
  expect(()=>simulate(field,{...rule,duration:999})).toThrow()
})
test('저지대로 모인 빗물이 건물 셀을 통과하지 않고 지붕 유출과 경계 유출을 합산해 보존된다',()=>{
  const b=flat(7)
  b.ground[24]=-1
  b.blocked[3]=1
  const r=simulate(b,rule)
  const end=r.frames.at(-1)!
  expect(end.depth[24]).toBeGreaterThan(.2)
  expect(end.depth[3]).toBe(0)
  expect(end.depth.reduce((a,v)=>a+v,0)*16+r.outflow+r.removed).toBeCloseTo(49*.06*16,4)
  const slope=flat(7)
  slope.ground=slope.ground.map((_,i)=>i%7)
  const runoff=simulate(slope,{...rule,loss:10})
  expect(runoff.outflow).toBeGreaterThan(0)
  expect(runoff.frames.at(-1)!.depth.reduce((a,v)=>a+v,0)*16+runoff.removed+runoff.outflow).toBeCloseTo(49*.06*16,4)
  b.blocked.fill(1)
  expect(()=>simulate(b,rule)).toThrow()
})

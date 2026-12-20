import {test,expect} from '@playwright/test'
import {sight,views,type Grid} from '../src/features/site/sight'

import {rooftops,design} from '../src/features/site/blocks'
import type {Building} from '../src/features/street/streetData'
const block:Building={rings:[[[-3,-3],[3,-3],[3,3],[-3,3]]],name:'검증',height:12,floors:null,heightSource:'record'}
test('71 지면과 표면 높이를 중복 합산하지 않고 불명확한 지붕은 보류한다',()=>{
  const g=flat()
  const b=rooftops(g,[block])
  expect(b.roof![40]).toBe(32)
  expect(sight(b,eye).hit).toBe(40)
  expect(sight(rooftops(g,[{...block,heightSource:'assumed'}]),eye).state).toBe(3)
  g.z[40]=32
  expect(rooftops(g,[block]).roof![40]).toBe(32)
  g.z[40]=45
  expect(sight(rooftops(g,[block]),eye).state).toBe(3)
})
test('72 배치한 건물을 지워 원본 복구, 중복·교차 도형 차단',()=>{
  const g=flat(),b=design(g,block.rings[0],15)
  expect(sight(rooftops(g,[b]),eye).state).toBe(2)
  expect(sight(g,eye).state).toBe(1)
  expect(()=>design(g,[[-6,-6],[6,6],[-6,6],[6,-6]],1)).toThrow()
  expect(()=>design(g,block.rings[0],-1)).toThrow()
  expect(()=>design(rooftops(g,[b]),block.rings[0],5)).toThrow()
})

import {parts,compareLots} from '../src/features/site/lots'
import type {XY} from '../src/core/geo'
const rect=(x:number,y:number,w:number,h:number):XY[]=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]]
test('73 격자 경계에 걸친 필지의 구멍과 범위 밖 면적을 보존한다',()=>{
  const g=flat()
  const p=parts(g,[[rect(-20,-4,28,8),rect(-1,-1,2,2)]])
  const a=new Uint8Array(81).fill(1),b=a.slice()
  b[40]=2
  const r=compareLots(p,a,b)
  expect(p.total).toBeCloseTo(220)
  expect(r.areas[1]).toBeCloseTo(12)
  expect(r.areas[4]).toBeCloseTo(16)
  expect(r.areas.reduce((a,b)=>a+b)).toBeCloseTo(220)
  expect(compareLots(p,a,b.fill(3)).ratio).toBeNull()
})
test('73 면적과 분류가 같은 필지 안에서만 대조된다',()=>{
  const p=parts(flat(),[[rect(-1,-1,2,2)]])
  expect(compareLots(p,new Uint8Array(81).fill(2),new Uint8Array(81).fill(1)).areas).toEqual([0,0,4,0,0])
})

function flat(n=9):Grid{
  return {n,d:4,z:new Float64Array(n*n).fill(20)}
}
const eye={from:36,to:44,eye:2,target:2,radius:40}
test('70 평지의 가시 면적과 반경, 골짜기와 능선의 차폐',()=>{
  const g=flat()
  expect(views(g,eye).area).toEqual([0,1296,0,0])
  expect(views(g,{...eye,from:40,radius:4}).area[1]).toBe(80)
  g.z[40]=10
  expect(sight(g,eye).state).toBe(1)
  g.z[40]=28
  expect(sight(g,eye).hit).toBe(40)
  expect(views(g,eye).cells[44]).toBe(2)
  g.z[39]=NaN
  expect(sight(g,eye).state).toBe(3)
  expect(views(g,eye).cells[44]).toBe(3)
  expect(()=>views(g,{...eye,eye:NaN})).toThrow()
})
test('70 모든 도착점에서 단면과 지도의 판단이 같다',()=>{
  const g=flat()
  g.z[35]=NaN;g.z[28]=100
  const v=views(g,eye)
  for(let i=0;i<81;i++)expect(v.cells[i]).toBe(sight(g,{...eye,to:i}).state)
  g.z[36]=NaN
  expect(views(g,eye).area[3]).toBe(1296)
})

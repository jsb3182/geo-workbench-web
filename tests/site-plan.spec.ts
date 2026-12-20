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

import {sun,shade,daylight,delta} from '../src/features/site/light'
const seoul:XY=[127,37.5]
test('74 동지 남중과 밤, 한 건물 북쪽의 그림자 길이',()=>{
  const s=sun(seoul,'2026-12-22',750)
  expect(s.alt).toBeCloseTo(29,0)
  expect(Math.abs(s.az-180)).toBeLessThan(3)
  const g=rooftops(flat(),[block])
  expect(shade(g,{alt:45,az:180})[13]).toBe(2)
  expect(shade(g,{alt:45,az:180})[4]).toBe(1)
  expect(shade(g,{alt:-5,az:180})[4]).toBe(0)
  expect(()=>sun(seoul,'2026-02-30',0)).toThrow()
})
test('75 일조의 연속 시간은 누적을 넘지 않으며 야간은 합산하지 않는다',()=>{
  const g=flat()
  const t=daylight(g,seoul,'2026-12-22',30,40)
  expect(t.total).toBeGreaterThan(510)
  expect(t.total).toBeLessThan(660)
  expect(t.longest).toBe(t.total)
  expect(daylight(rooftops(g,[block]),seoul,'2026-12-22',30,31).total).toBeLessThan(t.total)
})
test('76 같은 기준에서 비교 순서를 뒤집으면 차이 부호가 바뀐다',()=>{
  expect(delta(86,17)).toBe(-delta(17,86)!)
  expect(delta(null,12)).toBeNull()
})

import {interpret} from '../src/features/site/ask'
import {storm,roadRisk} from '../src/features/site/water'
import {side} from '../src/features/flood/floodModel'
test('77 기기 모델은 허용 도구만 골라야 하며 수치와 대상은 직접 검증한다',async()=>{
  expect((await interpret('그 건물만 3 m 낮추면?',18,true)).height).toBe(15)
  await expect(interpret('3m 낮춰',18,false)).rejects.toThrow()
  await expect(interpret('그 건물 400m 올려',18,true)).rejects.toThrow()
  expect((await interpret('오후 2시 그늘',12,true)).minute).toBe(840)
  expect((await interpret('앞이 탁 트일까',12,true,async()=> '조망')).tab).toBe('조망')
  await expect(interpret('무엇이든',12,true,async()=> '임의 코드')).rejects.toThrow()
  await expect(interpret('보고서를 자동 저장해',12,true)).rejects.toThrow()
})
test('78 강우 실험 물수지와 동일 외곽 높이 불변성',()=>{
  const field=flat(side),c={duration:30,loss:2,rain:60},g=rooftops(field,[block])
  const a=storm(g,c,50),b=storm(rooftops(field,[{...block,height:32}]),c,50)
  expect(Math.abs(a.residual)).toBeLessThan(.02)
  expect(a.frames[15].depth).toEqual(b.frames[15].depth)
  expect(storm(g,c,90).infiltration).toBeLessThan(a.infiltration)
})
test('79 길이 교차는 분석 영역 밖과 고도 불확실 구간을 제외한다',()=>{
  const g=flat(),depth=new Float32Array(81).fill(.2)
  const roads=[{line:[[-22,0],[22,0]] as XY[],ground:true}]
  const r=roadRisk(g,roads,depth)
  expect(r.wet).toBeCloseTo(36)
  expect(r.unknown).toBeCloseTo(8)
  expect(roadRisk(g,[{...roads[0],ground:false}],depth).unknown).toBeCloseTo(44)
})

test('77 비·빛·건물의 명확한 일상 표현과 모호한 후속 요청을 구분한다',async()=>{
  const never=async()=>{throw Error('모델이 필요하지 않습니다.')}
  for(const [text,tab] of [['비가 오면 물이 얼마나 고여','강우'],['건물이 산을 가리나','조망'],['한낮에 어두운 곳을 보고 싶어요','그림자'],['출근길에 물이 차나','경로'],['볕이 드는 시간','일조']])
    expect((await interpret(text,18,true,never)).tab).toBe(tab)
  await expect(interpret('A안 3m 낮춰',18,true,never,'B')).rejects.toThrow()
  await expect(interpret('한 건물 3m 낮추고 또 3m 높여',18,true)).rejects.toThrow()
  await expect(interpret('겨울에 그늘 보자',18,true)).rejects.toThrow()
  await expect(interpret('10m 정도 높이지 말아줘',18,true)).rejects.toThrow()
  expect((await interpret('보이는 쪽이 알고 싶어',18,true,async()=> '조망')).suggested).toBe(true)
})
test('70·71 유효 면적이 없을 때는 방향과 근거를 남기고 가시율을 보류한다',async()=>{
  const {visibilityNote}=await import('../src/features/site/sight')
  expect(visibilityNote([0,0,0,80368])).toContain('관찰점')
  expect(visibilityNote([10,0,90,0])).toContain('0%')
  expect(visibilityNote([0,10,10,80])).toContain('50%')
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

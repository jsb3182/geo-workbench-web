import {expect,test} from '@playwright/test'
import type {XY} from '../src/core/geo'
import {completeBuildings} from '../src/features/street/autoBuildings'
import type {Building} from '../src/features/street/streetData'
import {heightStats} from '../src/features/street/heightEvidence'
import {basin} from '../src/features/flood/floodModel'

const rect=(x:number,y=0,w=10,h=10):XY[]=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h]]
const current=(x=0):Building=>({
  name:'기존 건물',road:'시험로',rings:[rect(x)],floors:null,height:null,registered:false,
  area:100,totalArea:300,approved:'2022-10-03',below:1,useCode:'01000'
})
const extra=(x=0):Building=>({
  name:'동아시아 공개 건물',footprint:'eastAsia',rings:[rect(x)],floors:null,height:9.1,
  registered:false,heightSource:'satellite'
})
const recorded=(x=0):Building=>({...extra(x),height:19.2,registered:true,heightSource:'record',floors:6})

test('브이월드가 비어 있으면 공개 외곽을 추가해 높이 근거와 침수 장애물을 보존한다',()=>{
  const supplement=[extra(),recorded(20),{...extra(40),height:6,heightSource:'assumed' as const}]
  const original=structuredClone(supplement)
  const result=completeBuildings([],supplement)
  expect(result).toEqual(supplement.map(b=>({...b,supplemental:true})))
  expect(result[0].rings).not.toBe(supplement[0].rings)
  expect(heightStats(result).counts).toEqual({record:1,floors:0,satellite:1,assumed:1})
  expect(basin(new Float64Array(6561).fill(8),result).blocked[40*80+40]).toBe(1)
  expect(supplement).toEqual(original)
})

test('사각형 교차면적 비율이 70% 이상인 유일한 짝에서 높이만 채우고 빈 구역 건물만 추가한다',()=>{
  const base=[current(),current(20)],initial=structuredClone(base)
  const supplement=[{...extra(),rings:[rect(0,0,7)]},{...extra(20),rings:[rect(20,0,6.99)]},extra(50)]
  const result=completeBuildings(base,supplement)
  expect(result).toHaveLength(3)
  expect(result[0]).toEqual({...base[0],height:9.1,heightSource:'satellite',publicHeight:true})
  expect(result[1]).toBe(base[1])
  expect(result[2]).toEqual({...supplement[2],supplemental:true})
  expect(base).toEqual(initial)
})

test('명시값을 보호하고 기존 층수에는 공개 명시 높이만 우선하며 6m 가정은 높이 보완으로 세지 않는다',()=>{
  const base=[
    {...current(),height:15.7,registered:true},
    {...current(20),height:3*3.2,floors:3},
    {...current(40),height:12.8,floors:4},
    current(60),current(80),current(100)
  ]
  const result=completeBuildings(base,[recorded(),extra(20),recorded(40),
    {...extra(60),height:6,heightSource:'assumed'},
    {...extra(80),height:16,heightSource:'floors',floors:5},
    recorded(100)])
  expect(result[0]).toBe(base[0])
  expect(result[1]).toBe(base[1])
  expect(result[2]).toEqual({...base[2],height:19.2,registered:true,heightSource:'record',publicHeight:true})
  expect(result[3]).toBe(base[3])
  expect(result[4]).toEqual({...base[4],height:16,heightSource:'floors',floors:5,publicHeight:true})
  expect(result[5]).toMatchObject({height:19.2,heightSource:'record',registered:true,publicHeight:true})
  expect(completeBuildings(base,[])).toBe(base)
})

test('다면 일치와 부분 중복은 보류하고 안뜰·접경·영역 밖을 구분한다',()=>{
  const a=current(),b=current(8)
  expect(completeBuildings([a,b],[extra()])).toEqual([a,b])
  expect(completeBuildings([a],[extra(),extra(9)])).toEqual([a])
  const court={...a,rings:[rect(-30,-30,60,60),rect(-15,-15,30,30)]}
  const result=completeBuildings([court],[extra(),extra(30),extra(160),extra(190)])
  expect(result).toHaveLength(3)
  expect(result[0]).toBe(court)
  expect(result.slice(1).every(b=>b.supplemental)).toBe(true)
})

test('유효하지 않은 도형·높이와 처리 상한을 넘은 자료는 기존 조회를 그대로 보존한다',()=>{
  const base=[current()]
  for(const invalid of [
    {...extra(20),rings:[[[0,0],[3,3],[0,3],[3,0]] as XY[]]},
    {...extra(20),rings:[rect(1200)]},
    {...extra(20),rings:[Array(1201).fill([20,0])]},
  ])expect(completeBuildings(base,[extra(),invalid])).toEqual(base)
  expect(completeBuildings(base,Array(1000).fill(extra()))).toEqual(base)
  expect(completeBuildings(Array(999).fill(current()),[extra(20)])).toHaveLength(999)
  for(const height of [NaN,-1,360.1])expect(completeBuildings(base,[{...extra(),height}])).toEqual(base)
})

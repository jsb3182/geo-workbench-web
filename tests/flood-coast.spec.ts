import {expect,test} from '@playwright/test'
import Papa from 'papaparse'
import {heightStats} from '../src/features/street/heightEvidence'
import {basin,calculate,side,simulate,spacing,type Basin} from '../src/features/flood/floodModel'
import {floodCSV,timingCSV} from '../src/features/flood/floodExport'
import type {Building} from '../src/features/street/streetData'

const rain={rain:80,loss:0,duration:60}
const wetland=Float64Array.from({length:(side+1)**2},(_,i)=>i%(side+1)<=40?0:3)
const building:Building={rings:[[[-8,-8],[8,-8],[8,8],[-8,8],[-8,-8]]],height:10,name:'',floors:3}

test('전국 모드에서만 표고 0m 이하가 지붕보다 우선하며 해수면은 강우와 침수 집계에서 빠진다',()=>{
  const field=basin(wetland,[building],true)
  const idx=40*side
  expect(field.blocked[idx+39]).toBe(2)
  expect(field.blocked[idx+40]).toBe(1)
  expect(basin(wetland,[building]).blocked[idx+39]).toBe(1)
  expect(basin(wetland,[]).blocked[idx]).toBe(0)
  const r=simulate(field,{...rain,loss:5,pervious:25})
  const end=r.frames.at(-1)!
  for(const frame of r.frames){
    expect(frame.depth.every((v,i)=>!field.blocked[i]||v===0)).toBe(true)
    expect(frame.area).toBeLessThanOrEqual((40*side-8)*spacing**2)
  }
  const water=end.depth.reduce((a,v)=>a+v,0)*spacing**2
  expect(r.outflow).toBeGreaterThan(0)
  expect(r.removed+r.outflow+end.infiltrated!+water).toBeCloseTo(.08*40*side*spacing**2,3)
  const sea=new Float64Array(wetland.length).fill(-1)
  expect(()=>simulate(basin(sea,[],true),rain)).toThrow()
  expect(simulate(basin(sea,[]),rain).frames[30].area).toBe((side*spacing)**2)
})

test('해안의 네 방향이 모두 열리고, 지붕 유출은 바다를 가로질러 육지로 넘어가지 않는다',()=>{
  const field:Basin={size:3,ground:Float64Array.of(0,0,0,0,3,0,0,0,0),blocked:Uint8Array.of(2,2,2,2,0,2,2,2,2)}
  const island=simulate(field,rain)
  // 5초마다 빗물을 더한 뒤 수심의 80%가 네 방향으로 빠진다.
  expect(island.frames[1].depth[4]).toBeCloseTo(rain.rain*5/3600000/4,9)
  expect(island.outflow).toBeCloseTo(.08*spacing**2,7)
  field.blocked[0]=1
  field.ground[0]=10
  const roof=simulate(field,rain)
  expect(roof.frames[1].depth[4]).toBe(island.frames[1].depth[4])
  expect(roof.outflow).toBeCloseTo(.08*2*spacing**2,7)
})

test('실제 외곽이 지붕 칸을 바꾸고 표시 높이만 바꾼 경우에는 물길이 일치한다',()=>{
  const ground=new Float64Array((side+1)**2).fill(30)
  const missing=basin(ground,[],true)
  const item:Building={...building,floors:null,height:22.3,heightSource:'satellite',footprint:'eastAsia'}
  const filled=basin(ground,[item],true),assumed=basin(ground,[{...item,height:6,heightSource:'assumed'}],true)
  expect(missing.blocked.filter(Boolean)).toHaveLength(0)
  expect(filled.blocked.filter(Boolean)).toHaveLength(16)
  expect(filled.blocked).toEqual(assumed.blocked)
  expect(filled.ground).toEqual(assumed.ground)
  const run=calculate(filled,rain)
  for(const save of [floodCSV,timingCSV]){
    const csv=save(run,'national','2026-12-19',{count:1,evidence:heightStats([item])})
    expect(csv).toContain('위성 추정 1개')
    expect(csv).not.toContain('22.3m')
  }
})

test('두 종류 CSV는 지형 출처·변환일·해안 제외·건물 상태를 구별하고 원본을 담지 않는다',()=>{
  const field:Basin={size:2,ground:Float64Array.of(1,1,2,0),blocked:Uint8Array.of(0,0,0,2)}
  const run=calculate(field,rain)
  const time='2026-12-16T00:00:00.000Z'
  for(const [count,buildError,status] of [[17,false,'건물 외곽 17개'],[0,false,'등록 건물 없음'],[0,true,'건물 자료 확인 실패']] as const){
    for(const save of [floodCSV,timingCSV]){
      const csv=save(run,'national',time,{built:'2026-12-10',count,buildError})
      const [header,...rows]=Papa.parse<string[]>(csv).data
      const origin=rows[0][header.indexOf('지형 출처')]
      for(const term of ['Mapzen','Copernicus','2026-12-10','표고 0m 이하','계산 제외',status])expect(origin).toContain(term)
      expect(csv).not.toMatch(/경도|위도|좌표|POINT|POLYGON/)
      expect(save(run,'national',time,{built:'127.025,37.55',count})).not.toContain('127.025')
    }
  }
})

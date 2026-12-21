import {test,expect} from '@playwright/test'
import {roadSeries,roadRisk,type Road} from '../src/features/site/water'
import {type Grid} from '../src/features/site/sight'

test('강우 시각마다 도로 분할과 상세 합계가 같고 수심 결측이 다음 시각으로 남지 않는다',()=>{
  const g:Grid={n:4,d:4,z:new Float64Array(16).fill(3),owner:new Int32Array(16).fill(-1)}
  g.z[4]=NaN
  g.owner![6]=1
  const roads:Road[]=[
    {line:[[-12,-2],[12,-2],[12,-2],[0,0]],ground:true},
    {line:[[-7,-7],[7,7]],ground:false},
    {line:[[0,0],[0,6]],ground:true}]
  const frames=[NaN,.04,0].map(h=>({depth:new Float32Array(16).fill(h)}))
  const series=roadSeries(g,roads,frames)
  expect(series).toEqual(frames.map(f=>{
    const {wet,dry,unknown,perRoad}=roadRisk(g,roads,f.depth)
    return {wet,dry,unknown,perRoad}
  }))
  expect(series[0].perRoad[2].reasons).toEqual({'수심 결측':6})
  expect(series[1].perRoad[2]).toEqual({wet:6,dry:0,unknown:0,reasons:{}})
  expect(series[2].perRoad[2].dry).toBe(6)
  expect(series[0].perRoad[0].reasons['표고 결측']).toBe(4)
  // 같은 칸을 수평으로 4 m 지나고 되돌아올 때 기울기 1/6인 대각선으로 한 번 더 지난다.
  expect(series[1].perRoad[0].reasons['건물']).toBeCloseTo(4+Math.hypot(4,4/6),12)
  expect(series[0].perRoad[1].unknown).toBeCloseTo(Math.sqrt(392))
  expect(roadSeries(g,[],frames)[0].perRoad).toEqual([])
  expect(()=>roadSeries(g,roads,[frames[0],{depth:new Float32Array(3)}])).toThrow(/격자/)
})
test('분할 구간 5만 개 제한과 비정상 좌표 거부는 집계에도 동일하다',()=>{
  const g={n:80,d:4,z:new Float64Array(6400)}
  const frames=[{depth:new Float32Array(6400)}]
  const road:Road={ground:true,line:Array.from({length:700},(_,i)=>[i%2?-158:158,0])}
  expect(()=>roadSeries(g,[road],frames)).toThrow(/짧은/)
  expect(()=>roadSeries(g,[{...road,line:[[0,1],[NaN,2]]}],frames)).toThrow(/좌표/)
})

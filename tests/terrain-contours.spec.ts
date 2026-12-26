import {expect,test} from '@playwright/test'
import {createSurface,frame} from '../src/features/terrain/terrain'
import {contours,triangulate} from '../src/features/terrain/contours'
import {exportContours} from '../src/features/terrain/contourExport'
import {terrainQuestion} from '../src/features/chat/questionText'
import type {XY} from '../src/core/geo'

const center:XY=[127,37]
const height=(f:(x:number,y:number)=>number)=>({height:f})
test('평면의 20m 등고선은 북쪽에서 남쪽까지 일정한 경도이고 3D와 같은 높이를 쓴다',()=>{
  const grid=triangulate(height(x=>100+x*10),3)
  expect(grid.indices.length).toBe(6*6*6)
  expect(grid.min).toBe(70)
  expect(grid.max).toBe(130)
  const result=contours(grid,20)
  expect(result.lines.map(l=>l.height)).toEqual([80,100,120])
  for(const {height:z,segments} of result.lines){
    expect(segments.length).toBe(6*4)
    for(let i=0;i<segments.length;i+=2)expect(segments[i]).toBe((z-100)/10)
  }
  const collection=exportContours({lines:result.lines,center,built:'2026-01-01',interval:20})
  expect(collection.features).toHaveLength(3)
  const middle=collection.features.find(v=>v.properties.elevation_m===100)!
  expect(middle.geometry.type).toBe('MultiLineString')
  const [path]=middle.geometry.coordinates
  expect(middle.geometry.coordinates.length).toBe(1)
  expect(path).toHaveLength(7)
  for(const p of path)expect(p[0]).toBeCloseTo(127,8)
  expect(Math.min(...path.map(p=>p[1]))).toBeCloseTo(frame(center).point(0,3)[1],7)
  expect(Math.max(...path.map(p=>p[1]))).toBeCloseTo(frame(center).point(0,-3)[1],7)
})

test('삼각면 보간과 정점·능선 중복, 폐곡선을 구별한다',()=>{
  const slope=contours(triangulate(height(x=>101+8*x),2),10)
  for(const layer of slope.lines)for(let j=0;j<layer.segments.length;j+=2)
    expect(101+layer.segments[j]*8).toBeCloseTo(layer.height,7)
  const ridge=contours(triangulate(height(x=>100+5*Math.abs(x)),2),20)
  expect(ridge.lines[0].segments.length).toBe(4*4)
  const hill=contours(triangulate(height((x,y)=>130-20*(Math.abs(x)+Math.abs(y))),3),20)
  const feature=exportContours({lines:hill.lines,center,built:'2026-01-01',interval:20})
    .features.find(f=>f.properties.elevation_m===120)!
  const [loop]=feature.geometry.coordinates
  expect(loop[0]).toEqual(loop.at(-1))
  expect(loop.length).toBeGreaterThan(4)
})

test('바다와 결측 칸은 메우지 않고 평지에 선이나 높이를 만들지 않는다',()=>{
  for(const z of [NaN,0,-7,4100,Infinity]){
    const grid=triangulate(height((x,y)=>!x&&!y?z:100+10*x),1)
    expect(grid.indices.length).toBe(0)
    expect(contours(grid,10).lines).toHaveLength(0)
  }
  const grid=triangulate(height((x,y)=>y===0?NaN:100+10*x),3)
  const layer=contours(grid,20).lines.find(l=>l.height===100)!
  const geo=exportContours({lines:[layer],center,built:'2026-01-01',interval:20})
  expect(geo.features[0].geometry.coordinates).toHaveLength(2)
  const flat=triangulate(createSurface(center,()=>100),10)
  expect(contours(flat,10).lines).toEqual([])
  expect(()=>contours(flat,0)).toThrow()
  expect(()=>triangulate(height(()=>1),201)).toThrow()
})

test('과도하게 복잡한 등고선은 일부만 저장하지 않는다',()=>{
  const grid=triangulate(height((x,y)=>(x+y)%2?4000:1),30)
  const result=contours(grid,10)
  expect(result.limited).toBe(true)
  expect(result.lines).toEqual([])
})

test('한국어 등고선 요청에서 지역·부정·지원하지 않는 간격을 버리지 않는다',()=>{
  for(const q of ['여기 등고선 그려 줘','현재 지도에 등고선을 표시해 줘','이 화면의 등고선 보여쥐'])expect(terrainQuestion(q),q).toBe('contour')
  for(const q of ['여기 등고선을 3D로 보여줘','지형을 입체로 보고 싶어','3D 지형 분석','현재 화면에 3D 등고선 그려줘'])expect(terrainQuestion(q),q).toBe('relief')
  for(const q of ['등고선이 무슨 뜻이야?','강릉 3D 지형 보여줘','2m 등고선','지형을 입체로 그리지 마','등고선과 침수를 같이 그려줘','3D 건물','이전 위치의 등고선 삭제'])expect(terrainQuestion(q),q).toBeUndefined()
})

import {test,expect} from '@playwright/test'
import proj4 from 'proj4'
import {intersectLayers,partitionLayers} from '../src/features/analysis/layerIntersection'
import type {Layer,Surface} from '../src/features/snap/snap'

function box(x:number,y=0,w=10,h=10){
  return {type:'Polygon' as const,coordinates:[[[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]].map(([a,b])=>[200000+a,600000+b])]}
}
function layer(...faces:Surface[]):Layer{
  return {name:'경계',crs:'5186',source:{size:0},faces,xyOnly:true,
    rows:[{values:{}},...faces.map((_,face)=>({face,values:{비공개:'원본 속성'}}))]}
}
test('행별 교차 면적을 계산하고 선택 순서나 빈 행 때문에 원본 행 번호가 바뀌지 않는다',()=>{
  const a=layer(box(0),box(20)),b=layer(box(5),box(25))
  const before=structuredClone([a,b])
  const all=intersectLayers({layer:a},{layer:b})
  expect(all.area).toBe(100)
  expect(all.layer.rows?.map(r=>r.values)).toEqual([{row_a:2,row_b:2,area_m2:50},{row_a:3,row_b:3,area_m2:50}])
  expect(intersectLayers({layer:a,ids:[1]},{layer:b,ids:[1,0]}).layer.rows?.[0].values).toEqual({row_a:3,row_b:3,area_m2:50})
  expect(intersectLayers({layer:a,ids:[1]},{layer:b,ids:[0]}).layer.faces).toEqual([])
  expect([a,b]).toEqual(before)
})
test('경계선과 꼭짓점만 닿으면 제외하고 구멍과 다중 면을 보존한다',()=>{
  const hole=box(0)
  hole.coordinates.push(box(2,2,4,4).coordinates[0].reverse())
  const a=layer(hole),b=layer(box(10),box(10,10),box(3,3,1,1),box(-1,-1,12,12))
  const result=intersectLayers({layer:a},{layer:b})
  expect(result.area).toBe(84)
  expect(result.layer.faces).toHaveLength(1)
  const multi=layer({type:'MultiPolygon',coordinates:[box(0).coordinates,box(20).coordinates,box(40).coordinates]})
  const mixed=intersectLayers({layer:multi},{layer:layer(box(5,0,35,10))})
  expect(mixed.layer.faces).toHaveLength(1)
  expect(mixed.layer.faces[0].type).toBe('MultiPolygon')
  expect(mixed.area).toBe(150)
})
test('경위도와 투영 좌표계를 같은 5186 평면에서 교차한다',()=>{
  const raw=box(5)
  const b=layer({...raw,coordinates:raw.coordinates.map(r=>r.map(p=>proj4('EPSG:5186','EPSG:4326',p)))})
  b.crs='4326'
  const result=intersectLayers({layer:layer(box(0))},{layer:b})
  expect(result.layer.crs).toBe('5186')
  expect(result.area).toBeCloseTo(50,4)
})
test('잘못된 선택을 전체로 확대하지 않고 좌표계 누락·자기 교차·한도 초과를 거부한다',()=>{
  const a=layer(box(0)),b=layer(box(0),box(2))
  for(const ids of [[],[-1],[0,0],[2],[.5]])expect(()=>intersectLayers({layer:a,ids},{layer:b})).toThrow(/선택/)
  expect(()=>intersectLayers({layer:{...a,crs:''}},{layer:b})).toThrow(/좌표계/)
  expect(()=>intersectLayers({layer:{...a,xyOnly:false}},{layer:b})).toThrow(/2차원/)
  const cross=layer(box(5),{type:'Polygon',coordinates:[[[0,0],[8,10],[0,10],[9,0],[0,0]]]})
  expect(()=>intersectLayers({layer:a},{layer:cross,ids:[1]})).toThrow(/2번 면/)
  expect(intersectLayers({layer:a},{layer:cross,ids:[0]}).area).toBe(50)
  for(const budget of [{pairs:1},{vertices:4},{features:1}]){
    expect(()=>intersectLayers({layer:a},{layer:b},budget)).toThrow(/한도/)
  }
})

test('잘라내기와 차집합은 중복 B를 한 번만 반영하고 A 원본 행별 면적을 보존한다',()=>{
  const a=layer(box(0),box(20),box(40),box(60))
  const b=layer(box(2,0,4),box(4,0,4),box(2,0,4),box(20),box(50),box(70,10))
  const original=structuredClone([a,b])
  const {inside,outside,inputArea,checked}=partitionLayers({layer:a},{layer:b})
  expect(checked).toBe(4)
  expect(inputArea).toBe(400)
  expect(inside.area).toBe(160)
  expect(outside.area).toBe(240)
  expect(inside.layer.rows?.map(r=>r.values)).toEqual([
    {row_a:2,area_m2:60,source_m2:100},{row_a:3,area_m2:100,source_m2:100}
  ])
  expect(outside.layer.rows?.map(r=>r.values.row_a)).toEqual([2,4,5])
  expect(outside.layer.faces[0].coordinates).toHaveLength(2)
  expect(intersectLayers({layer:a},{layer:b}).area).toBe(220)
  expect([a,b]).toEqual(original)
})
test('B의 구멍과 중복 섬, A의 다중 면을 보존하고 선택 범위만 처리한다',()=>{
  const donut=box(0)
  donut.coordinates.push(box(2,2,6,6).coordinates[0].reverse())
  const a=layer(box(-30),{type:'MultiPolygon',coordinates:[box(0).coordinates,box(20).coordinates]})
  const b=layer(donut,box(3,3,2,2),box(20))
  const r=partitionLayers({layer:a,ids:[1]},{layer:b,ids:[1,0]})
  expect(r.inputArea).toBe(200)
  expect(r.inside.area).toBe(68)
  expect(r.outside.area).toBe(132)
  expect(r.inside.layer.rows?.[0].values.row_a).toBe(3)
  expect(r.inside.layer.faces[0].coordinates).toHaveLength(2)
  expect(r.outside.layer.faces[0].coordinates).toHaveLength(2)
  expect(r.inside.layer.crs).toBe('5186')
  expect(r.outside.layer.crs).toBe('5186')
})
test('떨어진 면, 경계 접촉과 완전 포함을 빈 결과로 구별하고 입력 순서를 반영한다',()=>{
  const a=layer(box(0)),b=layer(box(-1,-1,12,12))
  const cover=partitionLayers({layer:a},{layer:b})
  expect(cover.outside.layer.faces).toHaveLength(0)
  expect(partitionLayers({layer:b},{layer:a}).outside.area).toBe(44)
  for(const other of [box(10),box(10,10),box(20)]){
    const r=partitionLayers({layer:a},{layer:layer(other)})
    expect(r.inside.layer.faces).toHaveLength(0)
    expect(r.outside.area).toBe(100)
  }
})
test('겹치는 A도 행마다 따로 계산하고 입력과 결과 한도를 적용한다',()=>{
  // 한도 경계는 두 B의 끝이 어긋나 중간 정점이 추가되지 않도록 완전히 일치하는 면을 쓴다.
  const a=layer(box(0),box(1)),b=layer(box(3),box(3))
  const r=partitionLayers({layer:a},{layer:b},{pairs:4,features:2,vertices:20})
  expect(r.inside.area).toBe(150)
  expect(r.outside.area).toBe(50)
  expect(()=>partitionLayers({layer:a,ids:[]},{layer:b})).toThrow(/선택/)
  for(const limits of [{pairs:3},{features:1},{vertices:19}]){
    expect(()=>partitionLayers({layer:a},{layer:b},limits)).toThrow(/한도/)
  }
})
test('서로 다른 좌표계와 비스듬한 경계에서 A의 면적이 보존된다',()=>{
  const a=layer(box(0))
  const b=layer({type:'Polygon',coordinates:[[[199998,599999],[200003,600011],[200013,600006],[199998,599999]]
    .map(p=>proj4('EPSG:5186','EPSG:4326',p))]})
  b.crs='4326'
  const r=partitionLayers({layer:a},{layer:b})
  expect(r.inside.area).toBeGreaterThan(0)
  expect(r.outside.area).toBeGreaterThan(0)
  expect(r.inside.area+r.outside.area).toBeCloseTo(100,6)
})

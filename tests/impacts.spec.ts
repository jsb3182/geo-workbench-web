import {test,expect} from '@playwright/test'
import proj4 from 'proj4'
import {bufferLayer,impactedParcels} from '../src/features/analysis/layerIntersection'
import type {Layer,Surface} from '../src/features/snap/snap'

const ring=(x:number,w:number,y=2,h=4)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]].map(([u,v])=>[200000+u,600000+v])
const box=(x:number,w:number,y=2,h=4):Surface=>({type:'Polygon',coordinates:[ring(x,w,y,h)]})
const layer=(...faces:Surface[]):Layer=>({name:'경계',crs:'5186',xyOnly:true,source:{size:0},faces,
  rows:[{values:{}},...faces.map((_,face)=>({face,values:{비고:'원본속성제외'}}))]})
const source={layer:layer(box(0,10,0,10),box(8,10,0,10))}
const parcels={layer:layer(box(-2,2),box(-3,2),box(1,3),box(6,6),box(20,2),box(18,4),box(30,1),
  {type:'MultiPolygon',coordinates:[[ring(-2,1)],[ring(30,1)]]})}
const merged=bufferLayer(source,2,true),each=bufferLayer(source,2,false)
const run=(zone:Layer,ids?:number[])=>impactedParcels({...parcels,ids},zone)
const summary=(out:ReturnType<typeof run>['covered'])=>out.layer.rows.map(
  ({values:v})=>[v.row_b,v.area_m2,v.overlap_m2,v.ratio_pct])

test('원본 행 기준으로 버퍼를 합산하고 접촉을 제외하며 부분 필지의 전체 도형을 보존한다',()=>{
  for(const zone of [merged.buffer.layer,each.buffer.layer]){
    const data=run(zone)
    expect(data.checked).toBe(8)
    expect(summary(data.covered)).toEqual([[2,8,8,100],[4,12,12,100],[5,24,24,100]])
    expect(summary(data.partial)).toEqual([[3,8,4,50],[7,16,8,50],[9,8,4,50]])
    expect(data.partial.layer.faces[2].coordinates).toHaveLength(2)
    expect(data.partial.area).toBe(32)
    expect(data.overlap).toBe(60)
    expect(data.partial.layer.rows[0].values).toMatchObject({zone:'buffer',distance_m:2,coverage:'partial'})
    expect(JSON.stringify(data)).not.toContain('원본속성제외')
  }
})
test('합친 띠와 필지별 띠의 범위를 구별하고 실제 선택한 행만 계산한다',()=>{
  const joined=run(merged.ring.layer)
  expect(summary(joined.covered)).toEqual([[2,8,8,100]])
  expect(joined.overlap).toBe(24)
  const individual=run(each.ring.layer,[3,1,0])
  expect(individual.checked).toBe(3)
  expect(summary(individual.covered)).toEqual([[2,8,8,100]])
  expect(individual.partial.layer.rows[1].values.ratio_pct).toBeCloseTo(200/3)
  expect(individual.overlap).toBe(28)
  expect(run(merged.ring.layer,[2,4,6]).overlap).toBe(0)
})
test('같은 위치의 별개 원본 행은 구분하고 반올림하면 100인 일부 포함도 따로 남긴다',()=>{
  const data=impactedParcels({layer:layer(box(0,1),box(0,1),box(19,1.000001),box(19.999999,2))},merged.buffer.layer)
  expect(data.covered.layer.faces).toHaveLength(2)
  expect(data.partial.layer.faces).toHaveLength(2)
  expect(data.partial.layer.rows[0].values.ratio_pct).toBeLessThan(100)
  expect(data.partial.layer.rows[1].values.ratio_pct).toBeGreaterThan(0)
})
test('경위도와 구멍이 있는 필지에서도 실제 면적을 분모로 삼는다',()=>{
  const donut:Surface={type:'Polygon',coordinates:[ring(16,8),ring(17,2,3,2).reverse()].map(
    points=>points.map(c=>proj4('EPSG:5186','EPSG:4326',c)))}
  const data=impactedParcels({layer:{...layer(donut),crs:'4326'}},merged.buffer.layer)
  expect(data.partial.layer.rows[0].values.area_m2).toBeCloseTo(28,4)
  expect(data.overlap).toBeCloseTo(12,4)
})
test('잘못된 기준·선택·차원과 후보·결과 한도를 거부한다',()=>{
  for(const ids of [[],[1,1],[-1]])expect(()=>run(merged.buffer.layer,ids)).toThrow(/선택/)
  expect(()=>run(parcels.layer)).toThrow(/영향권/)
  expect(()=>impactedParcels({layer:{...parcels.layer,xyOnly:false}},merged.buffer.layer)).toThrow(/2차원/)
  const p={...parcels,ids:[0,1]}
  expect(impactedParcels(p,merged.buffer.layer,{pairs:2,features:1,vertices:10}).overlap).toBe(12)
  for(const limits of [{pairs:1},{vertices:9},{features:0}])
    expect(()=>impactedParcels(p,merged.buffer.layer,limits)).toThrow(/한도/)
})

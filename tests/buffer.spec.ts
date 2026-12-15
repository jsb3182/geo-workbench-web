import {test,expect} from '@playwright/test'
import proj4 from 'proj4'
import {bufferLayer} from '../src/features/analysis/layerIntersection'
import type {Layer,Surface} from '../src/features/snap/snap'

const ring=(x:number,w=10,y=0)=>[[x,y],[x+w,y],[x+w,y+w],[x,y+w],[x,y]].map(([a,b])=>[200000+a,600000+b])
const box=(x:number):Surface=>({type:'Polygon',coordinates:[ring(x)]})
const layer=(...faces:Surface[]):Layer=>({name:'경계',faces,source:{size:0},crs:'5186',xyOnly:true,
  rows:[{values:{}},...faces.map((_,face)=>({face,values:{개인:'내보내지 않음'}}))]})
// 90도마다 12개 선분을 사용한 원의 넓이
const disk=(r:number)=>24*r*r*Math.sin(Math.PI/24)
const input={layer:layer(box(0),box(5),box(80))}

test('합친 버퍼에서 원본의 합집합만 한 번 빼고 떨어진 부분은 다중 면으로 묶는다',()=>{
  const {buffer,ring,sourceArea}=bufferLayer(input,2,true)
  expect(sourceArea).toBe(250)
  expect(buffer.area).toBeCloseTo(250+90*2+2*disk(2),6)
  expect(ring.area).toBeCloseTo(buffer.area-250,6)
  expect(buffer.layer.faces[0].coordinates).toHaveLength(2)
  expect(ring.layer.faces[0].coordinates).toHaveLength(2)
  expect(ring.layer.rows[0].values).toMatchObject({row_a:null,distance_m:2,n_source:3,source_m2:250,zone:'ring',segments:12})
  expect(JSON.stringify(buffer)).not.toContain('내보내지 않음')
})
test('개별 버퍼는 선택한 행 번호와 면적을 유지하며 다른 필지와 겹쳐도 각각 센다',()=>{
  const {buffer,ring,sourceArea}=bufferLayer({...input,ids:[1,0]},2,false)
  expect(sourceArea).toBe(200)
  expect(buffer.layer.rows.map(r=>r.values.row_a)).toEqual([2,3])
  expect(ring.layer.rows.map(r=>r.values.row_a)).toEqual([2,3])
  expect(buffer.area).toBeCloseTo(2*(100+80+disk(2)),6)
  expect(ring.area).toBeCloseTo(2*(80+disk(2)),6)
  const joined=bufferLayer({...input,ids:[1,0]},2,true)
  expect(joined.ring.area).toBeCloseTo(100+disk(2),6)
})
test('다중 면 내부의 구멍으로도 버퍼가 확장되고 구멍이 사라져도 띠의 면적은 보존된다',()=>{
  const l=layer({type:'MultiPolygon',coordinates:[[ring(0,20),ring(5,10,5).reverse()],[ring(80)]]})
  const small=bufferLayer({layer:l},1,true)
  expect(small.sourceArea).toBe(400)
  expect(small.ring.area).toBeCloseTo(120+2*disk(1)+36,6)
  expect(small.ring.layer.faces[0].coordinates).toHaveLength(3)
  const large=bufferLayer({layer:l},6,true)
  expect(large.ring.area).toBeCloseTo(720+2*disk(6)+100,6)
})
test('경위도 원본은 미터로 투영한 뒤 버퍼 거리를 적용한다',()=>{
  const ll=ring(0).map(c=>proj4('EPSG:5186','EPSG:4326',c))
  const result=bufferLayer({layer:{...layer({type:'Polygon',coordinates:[ll]}),crs:'4326'}},10.5,true)
  expect(result.buffer.layer.crs).toBe('5186')
  expect(result.ring.area).toBeCloseTo(420+disk(10.5),3)
})
test('잘못된 거리, 선택, 차원과 결과 한도 초과를 거부한다',()=>{
  for(const d of [NaN,-1,0,.099,50000.01,Infinity,'50' as never])
    expect(()=>bufferLayer(input,d,true)).toThrow(/거리/)
  for(const d of [.1,50000])expect(bufferLayer({layer:layer(box(0))},d,true).ring.area).toBeGreaterThan(0)
  for(const ids of [[],[2,2],[-1]])expect(()=>bufferLayer({...input,ids},1,true)).toThrow(/선택/)
  expect(()=>bufferLayer({layer:{...input.layer,xyOnly:false}},1,false)).toThrow(/2차원/)
  const {buffer,ring}=bufferLayer(input,1,false)
  const vertices=buffer.layer.vertices+ring.layer.vertices
  expect(bufferLayer(input,1,false,{vertices,features:3}).buffer.layer.rows).toHaveLength(3)
  expect(()=>bufferLayer(input,1,false,{vertices:vertices-1})).toThrow(/한도/)
  expect(()=>bufferLayer(input,1,false,{features:2})).toThrow(/한도/)
  expect(()=>bufferLayer(input,1,true,{vertices:100})).toThrow(/한도/)
})

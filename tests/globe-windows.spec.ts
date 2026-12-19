import {test,expect} from '@playwright/test'
import {windowPrimitive,type Facade} from '../src/features/map/globeWindows'
import type {XY} from '../src/core/geo'

// 경위도 0.00001도를 1m로 보는 시험 좌표계. 높이는 세 번째 축에 둔다.
class Item{
  constructor(options:any){Object.assign(this,options)}
}
const C={
  Cartesian3:{fromDegrees:(x:number,y:number,z:number)=>({x:(x-127)*1e5,y:(y-37)*1e5,z})},
  Geometry:Item,GeometryAttribute:Item,GeometryInstance:Item,PerInstanceColorAppearance:Item,Primitive:Item,
  BoundingSphere:{fromVertices:(rows:Float64Array)=>({n:rows.length})},
  ComponentDatatype:{DOUBLE:1,UNSIGNED_BYTE:2},PrimitiveType:{TRIANGLES:4}
}
const face=(w=12,d=9,h=9.6):Facade=>({base:25,roof:25+h,
  ring:[[127,37],[127+w/1e5,37],[127+w/1e5,37+d/1e5],[127,37+d/1e5]]})
const read=(faces:Facade[])=>windowPrimitive(C,faces)?.geometryInstances.geometry

test('양방향 외곽에서 유리와 하단틀은 벽 바깥 7cm에 있고 처마·지면을 넘지 않는다',()=>{
  for(const reversed of [false,true]){
    const block=face()
    if(reversed)block.ring.reverse()
    const before=structuredClone(block),p=windowPrimitive(C,[block])
    expect(p).toMatchObject({allowPicking:false,asynchronous:false,appearance:{flat:true,translucent:false}})
    const {attributes:{position,color},indices,boundingSphere}=p.geometryInstances.geometry
    expect(position.values).toBeInstanceOf(Float64Array)
    expect(color.values).toBeInstanceOf(Uint8Array)
    expect(color.normalize).toBe(true)
    expect(boundingSphere.n).toBe(position.values.length)
    expect(indices.length).toBeGreaterThan(100)
    const colors=new Set<string>(),sides=new Set<number>()
    const xyz=position.values
    for(let i=0;i<xyz.length;i+=3){
      const [x,y,z]=xyz.slice(i,i+3)
      const horizontal=[-x,x-12,-y,y-9]
      const away=Math.max(...horizontal)
      expect(away).toBeCloseTo(.07,4)
      expect(z>25.3&&z<34.5).toBe(true)
      sides.add(horizontal.indexOf(away))
      const k=i/3*4
      colors.add(color.values.slice(k,k+3).join(','))
      expect(color.values[k+3]).toBe(255)
    }
    expect(sides.size).toBe(4)
    expect(colors.size).toBeGreaterThanOrEqual(3)
    expect(block).toEqual(before)
  }
})

test('외곽 65동과 12,000창 이내를 한 번만 그리며 정점 번호가 넘치지 않는다',()=>{
  const blocks=(n:number,b:Facade)=>Array.from({length:n},()=>b)
  expect(read(blocks(100,face(6,7,3))).indices.length).toBe(read([face(6,7,3)]).indices.length*65)
  const g=read(blocks(70,face(55,40,65)))
  const n=g.attributes.position.values.length/3
  expect(n).toBeLessThanOrEqual(8*12000)
  expect(n).toBeGreaterThan(65535)
  expect(g.indices).toBeInstanceOf(Uint32Array)
  expect(g.indices.every((i:number)=>i>=0&&i<n)).toBe(true)
  expect(g.indices.length).toBe(n/8*12)
})

test('무효·자기 교차 외곽과 낮은 담, 미지원 SDK에서는 그리기를 건너뛴다',()=>{
  const bad:XY[]=[[127,37],[127.0001,37.0001],[127,37.0001],[127.0002,37]]
  expect(windowPrimitive(C,[{...face(),ring:bad},{...face(),ring:[]},face(2,2),face(10,10,1),
    {...face(),base:Infinity},{...face(),ring:[[NaN,37],...bad]}])).toBeUndefined()
  expect(windowPrimitive({},[face()])).toBeUndefined()
  expect(windowPrimitive({...C,Primitive:undefined},[face()])).toBeUndefined()
  expect(windowPrimitive({...C,Cartesian3:{fromDegrees:()=>{throw Error('미지원')}}},[face()])).toBeUndefined()
})

import {test,expect} from '@playwright/test'
import {xy,type XY} from '../src/core/geo'
import {globeShapes} from '../src/features/map/globeShape'
import type {Building} from '../src/features/street/streetData'

const center:XY=[129.36,36.02]
const [east,north]=xy(center,4326,5186)
const rect=(x:number,z:number,w=8,d=8):XY[]=>[[x,z],[x+w,z],[x+w,z+d],[x,z+d]]
const house=(x:number,z=0):Building=>({name:'표시하지 않을 자료명',road:'주소',height:6,floors:null,
  rings:[rect(x,z)],heightSource:'assumed',registered:false})
function local(p:XY){
  const [e,n]=xy(p,4326,5186)
  return [e-east,north-n] as XY
}

test('경도·위도로 한 번만 복원하고 가까운 건물부터 높이의 근거만 제공한다',()=>{
  const rows:Building[]=[{...house(42),height:17.3,heightSource:'satellite'},
    {...house(16),height:12.8,heightSource:'floors',floors:4},
    {...house(-4,-4),height:20,registered:true,heightSource:'record'},house(-40)]
  const copy=structuredClone(rows)
  const list=globeShapes(center,rows)
  expect(list.map(b=>[b.height,b.source])).toEqual([[20,'record'],[12.8,'floors'],[6,'assumed'],[17.3,'satellite']])
  expect(Object.keys(list[0]).sort()).toEqual(['height','probes','rings','source'])
  expect(list[0].rings[0]).toHaveLength(4)
  const [x,z]=local(list[0].rings[0][0])
  expect(x).toBeCloseTo(-4,4)
  expect(z).toBeCloseTo(-4,4)
  expect(Math.hypot(...local(list[0].probes[0]))).toBeLessThan(.1)
  expect(rows).toEqual(copy)
})

test('안뜰과 오목한 면의 빈 공간을 피하고 건물 안쪽에서 서로 떨어진 세 점을 찾는다',()=>{
  const court={...house(0),rings:[rect(-15,-15,30,30),rect(-12,-12,24,24)]}
  const bend={...house(0),rings:[[[0,0],[35,0],[35,3],[3,3],[3,30],[0,30]] as XY[]]}
  for(const b of [court,bend]){
    const shape=globeShapes(center,[b])[0]
    expect(shape.rings).toHaveLength(b.rings.length)
    expect(shape.probes).toHaveLength(3)
    const probes=shape.probes.map(local)
    for(const [i,[x,z]] of probes.entries()){
      if(b===court){
        expect(Math.max(Math.abs(x),Math.abs(z))).toBeGreaterThan(12.2)
        expect(Math.max(Math.abs(x),Math.abs(z))).toBeLessThan(14.8)
      }else{
        expect(x>.2&&x<34.8&&z>.2&&z<29.8&&(x<2.8||z<2.8)).toBe(true)
      }
      for(const [a,c] of probes.slice(0,i))expect(Math.hypot(x-a,z-c)).toBeGreaterThan(.9)
    }
  }
})

test('잘못된 홀·교차·과소·과다 도형과 잘못된 높이를 버리고 접경 건물은 유지한다',()=>{
  const bad:Building[]=[{...house(0),rings:[rect(-20,0),rect(10,10)]},
    {...house(0),rings:[rect(-20,0),rect(-20,1,2,2)]},
    {...house(0),rings:[[[0,0],[4,5],[0,4],[5,0]]]},
    {...house(0),rings:[rect(0,0,1,1)]},
    {...house(0),rings:[rect(NaN,0)]},{...house(0),height:15},
    {...house(0),rings:[Array.from({length:400},(_,i)=>[Math.sin(i),Math.cos(i)] as XY)]},
    house(50),house(53),house(320)]
  const valid=[house(-90),house(-82)]
  expect(globeShapes(center,[...bad,...valid])).toEqual(globeShapes(center,valid))
  expect(globeShapes(center,valid)).toHaveLength(2)
  expect(globeShapes([0,0],valid)).toEqual([])
  expect(globeShapes([NaN,36],valid)).toEqual([])
})

test('밀집 구역에서 가장 가까운 300동과 총 6천 정점을 초과하지 않는다',()=>{
  const rows=Array.from({length:324},(_,i)=>house((i%18-9)*10,(Math.floor(i/18)-9)*10))
  expect(globeShapes(center,rows)).toHaveLength(300)
  const polygons=rows.map(b=>{
    const [x,z]=b.rings[0][0]
    const ring=Array.from({length:32},(_,i):XY=>[x+4*Math.cos(i*Math.PI/16),z+4*Math.sin(i*Math.PI/16)])
    return {...b,rings:[ring]}
  })
  const shapes=globeShapes(center,polygons)
  expect(shapes.length).toBeGreaterThan(180)
  expect(shapes.flatMap(b=>b.rings.flat()).length).toBeLessThanOrEqual(6000)
})

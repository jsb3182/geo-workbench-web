import {expect,test} from '@playwright/test'
import {side,terrainPoints} from '../src/features/flood/floodModel'
import {groundAt,textureGrid,buildingPoint} from '../src/features/street/streetGround'
import {streetBox,toBuildings} from '../src/features/street/streetData'
import {xy,type XY} from '../src/core/geo'
import {streets} from '../src/features/scene/sceneTime'

test('전국 거리 바로가기에서 건물 범위와 위성지도 좌표가 3D 지형의 같은 꼭짓점을 덮는다',()=>{
  for(const center of Object.values(streets)){
    const points=terrainPoints(center)
    const {cols,rows,uv}=textureGrid(points)
    const [west,south,east,north]=streetBox(center).slice(4,-1).split(',').map(Number)
    expect(cols*rows).toBeLessThanOrEqual(25)
    expect(uv.length).toBe(points.length*2)
    expect(uv.every(v=>v>=0&&v<=1)).toBe(true)
    expect(uv[0]).toBeLessThan(uv[side*2])
    expect(uv[1]).toBeGreaterThan(uv[uv.length-1])
    expect(points.every(([x,y])=>x>=west-1e-7&&x<=east+1e-7&&y>=south-1e-7&&y<=north+1e-7)).toBe(true)
  }
  expect(()=>textureGrid([[0,0]])).toThrow()
  const pts=terrainPoints(streets['서울 시청'])
  pts[20]=[130,36]
  expect(()=>textureGrid(pts)).toThrow()
})

test('눈높이는 지형의 실제 두 삼각형을 따르고 가장자리와 잘못된 값에서도 안전하다',()=>{
  const h=new Float64Array((side+1)**2).fill(10)
  h[1]=14;h[side+1]=18;h[side+2]=30
  const at=groundAt(h)
  expect(at(0,0)).toBe(0)
  expect(at(-159,-159)).toBeCloseTo(3)
  expect(at(-157,-157)).toBeCloseTo(13)
  expect(at(-500,-160)).toBe(0)
  expect(at(160,160)).toBe(0)
  expect(()=>groundAt(new Float64Array(1))).toThrow()
  h[10]=NaN
  expect(()=>groundAt(h)).toThrow()
})

test('건물 선택 시 도로명과 중심 위치만 사용하고 내부 식별자를 노출하지 않는다',()=>{
  const c:XY=[127,38]
  const ring=[[0,0],[12,0],[12,8],[0,8],[0,0]].map(([x,y])=>xy([200000+x,600000-y],5186,4326))
  const [b]=toBuildings([{type:'Feature',geometry:{type:'Polygon',coordinates:[ring]},properties:{
    rd_nm:'테스트로',buld_nm:'도서관',bd_mgt_sn:'제외할 값',gro_flo_co:5}}],c)
  expect(b.road).toBe('테스트로')
  expect(JSON.stringify(b)).not.toContain('제외할 값')
  const [x,y]=xy(buildingPoint(c,b),4326,5186)
  expect(x).toBeCloseTo(200006,2)
  expect(y).toBeCloseTo(599996,2)
})

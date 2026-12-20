import {expect,test} from '@playwright/test'
import {createSurface,profile,step,frame,limit} from '../src/features/terrain/terrain'
import type {XY} from '../src/core/geo'

const center:XY=[127,37.5]
function field(f:(x:number,y:number)=>number){
  const {dx,dy}=frame(center)
  return createSurface(center,([x,y])=>f(Math.round((x-center[0])/dx),Math.round((center[1]-y)/dy)))
}

test('동쪽 30%, 북쪽 40%인 평면은 최급 경사 50%이고 횡단 방향마다 누적 상승이 다르다',()=>{
  const map=field((x,y)=>1000+9*x-12*y)
  expect(map.height(0,0)).toBeCloseTo(1000)
  expect(map.slope(0,0)).toBeCloseTo(.5)
  expect(Math.atan(map.slope(.5,.5))*180/Math.PI).toBeCloseTo(26.565,3)
  const path=profile(map,[[-4,0],[0,0],[0,-3]])
  expect(path.distance).toBe(210)
  expect(path.samples).toHaveLength(8)
  expect(path.up).toBeCloseTo(72)
  expect(path.down).toBe(0)
  expect(path.min).toBe(964)
  expect(path.max).toBe(1036)
  expect(path.samples.at(-1)).toMatchObject({z:1036,distance:210})
  const back=profile(map,[[0,-3],[0,0],[-4,0]])
  expect(back.down).toBeCloseTo(path.up)
  expect(back.up).toBe(0)
})

test('직각삼각형 대각선의 거리는 수평거리이며 평지는 끝점까지 0도다',()=>{
  const map=field(()=>23)
  const p=profile(map,[[0,0],[3,4]])
  expect(p.samples).toHaveLength(6)
  expect(p.distance).toBe(5*step)
  expect(p.samples.every(s=>s.z===23)).toBe(true)
  expect(map.slope(-limit,limit)).toBe(0)
  expect(map.slope(0,0)).toBe(0)
  expect(p.up+p.down).toBe(0)
  expect(p.gaps).toBe(0)
})

test('바다와 결측 지점을 건너 지형을 잇지 않으며 주변 경사는 보류한다',()=>{
  const map=field(x=>x===0?0:x===3?NaN:x<0?10:110)
  expect(map.height(-1,0)).toBe(10)
  expect(map.slope(-1,0)).toBeNaN()
  expect(map.height(-.5,0)).toBeNaN()
  expect(map.height(3,0)).toBeNaN()
  const path=profile(map,[[-3,0],[5,0]])
  expect(path.gaps).toBe(2)
  expect(path.up+path.down).toBe(0)
  expect(path.min).toBe(10)
  expect(path.max).toBe(110)
  const sea=profile(map,[[0,-1],[0,1]])
  expect(sea.min).toBeUndefined()
  expect(sea.max).toBeUndefined()
  expect(sea.gaps).toBe(1)
})

test('잘못된 좌표와 범위 이탈, 중복 연속점과 과도하게 긴 입력은 거부한다',()=>{
  for(const p of [[NaN,37],[127,Infinity],[122,35],[133,39],[127,40],[132.5,38]] as XY[])
    expect(()=>frame(p)).toThrow()
  const map=field(()=>80)
  for(const points of [[],[[0,0]],[[0,0],[0,0]],[[1,1],[limit+1,0]],[[0,0],[1,NaN]],Array.from({length:33},(_,i)=>[i,0])] as XY[][])
    expect(()=>profile(map,points)).toThrow()
  expect(profile(map,Array.from({length:32},(_,i)=>[i,0])).distance).toBe(31*step)
})

test('북쪽에서는 같은 가로 30m가 더 긴 경도 간격이고 좌표 왕복 시 북쪽의 위도가 높다',()=>{
  const south=frame([126,33]),north=frame([128,38])
  expect(north.dx).toBeGreaterThan(south.dx)
  expect(north.dx).toBeCloseTo(.0003416,6)
  expect(north.dy).toBeCloseTo(.0002703,6)
  const map=field(()=>70)
  expect(map.point(0,0)).toEqual(center)
  expect(map.point(1,-1)[1]).toBeGreaterThan(center[1])
})

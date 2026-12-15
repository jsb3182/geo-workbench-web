import {expect,test} from '@playwright/test'
import * as T from 'three'
import {schoolTrail} from '../src/features/street/schoolTrail'
import type {XY} from '../src/core/geo'
import type {Building} from '../src/features/street/streetData'
import {schoolPath,routePose} from '../src/features/street/schoolPath'

const box=(x:number,z:number,w:number,h:number):XY[]=>[[x,z],[x+w,z],[x+w,z+h],[x,z+h]]
const block=(rings:XY[][]):Building=>({name:'예제',rings,floors:null,height:null})

test('지면 범위와 최소 간격, 총길이와 점 개수의 한계를 검사한다',()=>{
  const path=schoolPath([],160)
  path.pick([0,0])
  expect(path.state.points).toHaveLength(0)
  path.action('edit')
  for(const bad of [[NaN,0],[0,Infinity],[160.01,0],[0,-161]] as XY[])path.pick(bad)
  expect(path.state.points).toHaveLength(0)
  path.pick([160,-160]);path.pick([160,-159.1])
  expect(path.state.points).toHaveLength(1)
  path.pick([160,-159])
  expect(path.state.length).toBe(1)
  path.action('clear')
  for(const x of [-150,150,-150,150,-150,150,-150])path.pick([x,0])
  expect(path.state.length).toBe(1500)
  expect(path.state.message).toContain('1,500')
  path.action('clear')
  for(let i=0;i<49;i++)path.pick([i,0])
  expect(path.state.points).toHaveLength(48)
  expect(path.state.message).toContain('48')
})

test('건물 내부, 외벽 접촉과 얇은 건물 관통을 거부하고 안뜰 내부 이동은 허용한다',()=>{
  const path=schoolPath([block([box(-5,-5,10,10),box(-3,-3,6,6)]),block([box(12.03,-5,.01,10)])],160)
  path.action('edit')
  path.pick([4,0]);path.pick([-5,2])
  expect(path.state.points).toHaveLength(0)
  path.pick([-1,0]);path.pick([1,0]);path.pick([15,0])
  expect(path.state.length).toBe(2)
  expect(path.state.message).toContain('건물')
  path.action('clear')
  path.pick([7,0]);path.pick([15,0]);path.pick([7,6]);path.pick([15,6])
  expect(path.state.points).toEqual([[7,0],[7,6],[15,6]])
  path.action('clear')
  path.pick([-10,-5]);path.pick([10,-5])
  expect(path.state.points).toHaveLength(1)
})

test('수평 누적 거리로 모서리를 지나고 수동 위치 이동과 일시정지, 종점 도착을 구분한다',()=>{
  const path=schoolPath([],115)
  path.action('edit')
  path.pick([0,0]);path.pick([3,4]);path.pick([3,14])
  path.action('finish')
  expect(path.state).toMatchObject({length:15,distance:0,editing:false,walking:false})
  expect(routePose(path.state.points,5)).toMatchObject({x:3,z:4})
  expect(routePose(path.state.points,8)).toMatchObject({x:3,z:7})
  path.action('walk');path.advance(1)
  expect(path.state.distance).toBeCloseTo(1.32)
  path.action('pause');path.advance(12)
  expect(path.state.distance).toBeCloseTo(1.32)
  path.seek(8);path.advance(2)
  expect(path.state).toMatchObject({distance:8,walking:false})
  path.seek(NaN)
  expect(path.state.distance).toBe(8)
  path.action('resume');path.advance(20)
  expect(path.state).toMatchObject({distance:15,walking:false})
  expect(path.state.message).toContain('도착')
  const end=routePose(path.state.points,15)
  expect(end).toMatchObject({x:3,z:14,dx:0,dz:1})
  path.action('walk')
  expect(path.state).toMatchObject({distance:0,walking:true})
  path.action('exit')
  expect(path.state).toMatchObject({length:15,walking:false,editing:false})
  path.action('edit');path.action('undo')
  expect(path.state).toMatchObject({length:5,distance:0,editing:true})
  path.action('clear')
  expect(path.state.points).toHaveLength(0)
  path.action('walk')
  expect(path.state.walking).toBe(false)
})

test('경사면의 경로와 눈높이를 맞추고 지점 변경 때 이전 메시를 해제한다',()=>{
  const scene=new T.Scene(),camera=new T.PerspectiveCamera()
  const at=(x:number,z:number)=>.08*x+.17*z
  const display=schoolTrail(scene,camera,at)
  const path=schoolPath([],160)
  path.action('edit');path.pick([1,2]);path.pick([4,6]);path.pick([4,16])
  display(path.state,false)
  const strip=scene.children[0] as T.Mesh,cursor=scene.children[1] as T.Mesh
  const positions=strip.geometry.getAttribute('position')
  expect(positions.count).toBeGreaterThan(100)
  for(let i=0;i<positions.count;i++){
    const gap=positions.getY(i)-at(positions.getX(i),positions.getZ(i))
    if(!(gap>.1&&gap<.3))throw Error('경로 표시가 지면 높이와 맞지 않습니다.')
  }
  const geometry=strip.geometry
  let disposed=false
  geometry.addEventListener('dispose',()=>{disposed=true})
  path.seek(8)
  display(path.state,true)
  expect(camera.position.toArray()).toEqual([4,at(4,9)+1.65,9])
  expect(cursor.visible).toBe(false)
  path.action('exit')
  display(path.state,false)
  expect(cursor.visible).toBe(true)
  expect(cursor.position.x).toBe(4)
  expect(cursor.position.z).toBe(9)
  expect(disposed).toBe(false)
  path.action('clear')
  display(path.state,false)
  expect(disposed).toBe(true)
  expect(strip.visible||cursor.visible).toBe(false)
  expect(strip.geometry.getAttribute('position').count).toBe(0)
})

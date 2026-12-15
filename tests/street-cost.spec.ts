import {expect,test} from '@playwright/test'
import * as T from 'three'
import {streetMotion} from '../src/features/street/streetScene'
import {town} from '../src/features/street/town'
import {flat} from '../src/features/street/streetGround'
import type {Building} from '../src/features/street/streetData'

test('일시정지와 재생 직후에는 보행자 관절을 다시 계산하지 않는다',()=>{
  const scene=new T.Scene()
  const moving=streetMotion(scene,[{x:0,z:0,dx:20,dz:0}],false,flat)
  const {instanceMatrix,count}=scene.children[0] as T.InstancedMesh
  expect(count).toBeGreaterThan(0)
  const version=instanceMatrix.version
  const start=instanceMatrix.array.slice()
  for(let i=0;i<60;i++)expect(moving(false,.016)).toBe(false)
  expect(moving(true,0)).toBe(true)
  expect(instanceMatrix.version).toBe(version)
  expect(moving(true,.05)).toBe(true)
  expect(instanceMatrix.version).toBe(version+1)
  expect(instanceMatrix.array).not.toEqual(start)
  expect(moving(false,.05)).toBe(false)
  expect(instanceMatrix.version).toBe(version+1)
})

test('보행로가 없는 구역에서는 보행자 메시나 연속 화면 갱신을 만들지 않는다',()=>{
  const scene=new T.Scene()
  const moving=streetMotion(scene,[],false,flat)
  expect(moving(true,.05)).toBe(false)
  expect(scene.children).toHaveLength(0)
})

const box=(name:string,x:number,h:number):Building=>({
  name,rings:[[[x-2,-2],[x+2,-2],[x+2,2],[x-2,2]]],floors:null,height:h
})

test('층수가 없는 건물은 창문 캔버스 없이 그리며 선택 후보가 있을 때만 지형 가림을 검사한다',()=>{
  const city=town(new T.Group(),[box('낮은 집',0,2),box('높은 집',0,6),box('바깥',165,8)],flat)
  const ground=new T.Mesh(new T.PlaneGeometry(400,400).rotateX(-Math.PI/2))
  let checks=0
  const intersect=ground.raycast.bind(ground)
  ground.raycast=(ray,hits)=>{checks++;intersect(ray,hits)}
  const down=(x:number)=>new T.Raycaster(new T.Vector3(x,15,0),new T.Vector3(0,-1,0))
  expect(city.pick(down(40),ground)).toBeUndefined()
  expect(city.pick(down(165),ground)).toBeUndefined()
  expect(checks).toBe(0)
  expect(city.pick(down(0),ground)?.data.name).toBe('높은 집')
  expect(checks).toBe(1)
  ground.position.y=7
  ground.updateMatrixWorld()
  expect(city.pick(down(0),ground)).toBeUndefined()
  expect(city.pick(down(0))?.data.name).toBe('높은 집')
  expect(checks).toBe(2)
  city.dispose()
})

import {expect,test} from '@playwright/test'
import * as T from 'three'
import {town} from '../src/features/street/town'
import {flat} from '../src/features/street/streetGround'
import type {Building} from '../src/features/street/streetData'

// 화면 없이 실제 합성 메시와 UV, 재질 공유, 선택 영역을 검사한다.
function render(rows:Building[]){
  const scene=new T.Group()
  const ctx={fillRect(){},strokeRect(){},createLinearGradient(){return {addColorStop(){}}}}
  const previous=Object.getOwnPropertyDescriptor(globalThis,'document')
  const stub={createElement:()=>({getContext:()=>ctx})}
  Object.defineProperty(globalThis,'document',{configurable:true,value:stub})
  try{
    const city=town(scene,rows,flat)
    const meshes=scene.children as T.Mesh<T.BufferGeometry,T.MeshStandardMaterial>[]
    const facades=meshes.filter(m=>m.material.isMeshStandardMaterial)
    const walls=meshes.find(m=>m.material.vertexColors)!
    return {city,scene,facades,walls}
  }finally{
    if(previous)Object.defineProperty(globalThis,'document',previous)
    else Reflect.deleteProperty(globalThis,'document')
  }
}
const block=(x=0,width=10,floors=3,height=floors*3.2):Building=>({
  name:'합성 건물',floors,height,rings:[[[x,0],[x+width,0],[x+width,10],[x,10]]]
})

test('같은 건물의 외벽 색은 조회 순서와 중심 이동에 영향을 받지 않는다',()=>{
  const target=block(20)
  const a=render([target]),b=render([target,block(0,6)])
  const color=(r:typeof a)=>r.city.footprints.find(f=>f.data===target)!.mesh.geometry.getAttribute('color').array
  expect(color(a)).toEqual(color(b))
  const shifted=render([block(-4)])
  expect(shifted.city.footprints[0].mesh.geometry.getAttribute('color').array).toEqual(color(a))
  for(const r of [a,b,shifted])r.city.dispose()
})

test('천장이 높은 단층과 고층도 층별 창이 눌리지 않고 등록 높이를 넘지 않는다',()=>{
  for(const b of [block(0,12,1,7),block(0,24,18,68.4)]){
    const {city,scene,facades}=render([b])
    const uv=facades[0].geometry.getAttribute('uv')
    expect(Math.abs(uv.getY(0)-uv.getY(2))).toBe(b.floors===1?.5:8.5)
    expect(facades[0].material.roughness).toBe(b.floors===1?.74:.34)
    expect(new T.Box3().setFromObject(scene,true).max.y).toBeCloseTo(b.height!,3)
    city.dispose()
  }
})

test('지붕 마감을 적용해도 안뜰과 건물 외곽선에 새 면이 생기지 않는다',()=>{
  const b=block()
  b.rings.push([[2,2],[2,8],[8,8],[8,2]])
  const {city,walls}=render([b])
  const pick=(x:number)=>city.pick(new T.Raycaster(new T.Vector3(x,40,5),new T.Vector3(0,-1,0)))
  expect(pick(5)).toBeUndefined()
  expect(pick(-1)).toBeUndefined()
  expect(pick(1)?.data).toBe(b)
  expect(walls.material.map?.isTexture).toBe(true)
  city.dispose()
})

test('밀집 구역에서도 창 재질과 지붕 마감을 공유하고 저녁에는 창 조명만 사용한다',()=>{
  const rows=Array.from({length:999},(_,i)=>block(i%26*4,3+(i%22),1+i%15))
  const {city,facades,walls,scene}=render(rows)
  expect(facades.length).toBeLessThanOrEqual(8)
  expect(scene.children.length).toBeLessThanOrEqual(10)
  let disposed=0
  const watch=()=>disposed++
  walls.material.map!.addEventListener('dispose',watch)
  city.night(true)
  for(const {material:m} of facades){
    expect(m.emissiveMap).not.toBe(m.map)
    expect((m.emissiveMap!.image as HTMLCanvasElement).width).toBeLessThanOrEqual(128)
    expect(m.emissiveIntensity).toBeGreaterThan(.1)
    m.emissiveMap!.addEventListener('dispose',watch)
    m.map!.addEventListener('dispose',watch)
  }
  city.dispose()
  expect(disposed).toBe(facades.length*2+1)
})

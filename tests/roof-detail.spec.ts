import {test,expect} from '@playwright/test'
import * as T from 'three'
import {town} from '../src/features/street/town'
import {flat} from '../src/features/street/streetGround'
import {heightLegend} from '../src/features/street/heightEvidence'
import type {XY} from '../src/core/geo'
import type {Building} from '../src/features/street/streetData'

const rectangle:XY[]=[[-7,-4],[7,-4],[7,4],[-7,4]]
const house=(ring:XY[]=rectangle,height=6):Building=>({rings:[ring],height,registered:true,name:'표본',floors:null})
const down=(x:number,z:number)=>new T.Raycaster(new T.Vector3(x,40,z),new T.Vector3(0,-1,0))
const altitude=(mesh:T.Mesh,x:number,z:number)=>down(x,z).intersectObject(mesh,false)[0]?.point.y

test('근경 사각 지붕은 장축을 따라 경사지며 건물 경계와 높이, 기초를 보존한다',()=>{
  for(const reverse of [false,true]){
    const ring:XY[]=rectangle.map(([x,z])=>[.8*x-.6*z,.6*x+.8*z])
    if(reverse)ring.reverse()
    const b=house(ring)
    const original=JSON.stringify(b)
    const city=town(new T.Group(),[b],(x,z)=>2+.08*x-.06*z)
    const mesh=city.footprints[0].mesh
    expect(altitude(mesh,0,0)).toBeCloseTo(8,4)
    expect(altitude(mesh,3.2,2.4)).toBeCloseTo(8,4)
    expect(altitude(mesh,-1.8,2.4)).toBeLessThan(7.7)
    expect(altitude(mesh,1.8,-2.4)).toBeLessThan(7.7)
    const pos=mesh.geometry.getAttribute('position')
    expect(pos.count).toBeLessThanOrEqual(132)
    for(let i=0;i<pos.count;i++){
      const x=pos.getX(i),z=pos.getZ(i)
      expect(Math.abs(.8*x+.6*z)).toBeLessThanOrEqual(7.00001)
      expect(Math.abs(-.6*x+.8*z)).toBeLessThanOrEqual(4.00001)
      expect(pos.getY(i)).toBeLessThanOrEqual(8.00001)
    }
    expect(city.pick(down(1,1))?.data).toBe(b)
    expect(JSON.stringify(b)).toBe(original)
    city.dispose()
  }
})

test('안뜰·불규칙한 외곽·고층·급경사·원경에는 합성 경사를 만들지 않는다',()=>{
  const inner:XY[]=[[-1,-1],[-1,1],[1,1],[1,-1]]
  const sample=[{...house(),rings:[rectangle,inner]},house([[-7,-4],[7,-4],[4,4],[-7,4]]),house(rectangle,15)]
  const city=town(new T.Group(),sample,flat)
  for(const {data,mesh} of city.footprints)expect(altitude(mesh,0,3)).toBeCloseTo(data.height!,4)
  expect(altitude(city.footprints[0].mesh,0,0)).toBeUndefined()
  city.dispose()
  const steep=town(new T.Group(),[house()],x=>x*.7)
  expect(altitude(steep.footprints[0].mesh,0,3)).toBeCloseTo(6,4)
  steep.dispose()
  const far=town(new T.Group(),[house(rectangle.map(([x,z])=>[x+136,z]))],flat)
  expect(altitude(far.footprints[0].mesh,136,3)).toBeCloseTo(6,4)
  far.dispose()
})

test('지붕은 기존 벽과 함께 그리며 높이 근거 색상과 선택용 자원 해제를 유지한다',()=>{
  const scene=new T.Group()
  const city=town(scene,Array.from({length:80},()=>house()),flat)
  expect(scene.children).toHaveLength(1)
  expect(city.footprints.filter(({mesh})=>mesh.geometry.getAttribute('position').count>36)).toHaveLength(70)
  const geometry=(scene.children[0] as T.Mesh).geometry
  const colors=geometry.getAttribute('color')
  const before=colors.array.slice()
  city.tint(true)
  expect(new T.Color().fromBufferAttribute(colors,55).getHexString()).toBe(heightLegend.assumed.color.slice(1))
  city.tint(false)
  expect(colors.array).toEqual(before)
  let disposed=0
  for(const {mesh} of city.footprints)mesh.geometry.addEventListener('dispose',()=>disposed++)
  city.dispose()
  expect(disposed).toBe(80)
  geometry.dispose()
})

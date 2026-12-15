import {test,expect} from '@playwright/test'
import {toBuildings,walkingPaths,streetBox,poseAt} from '../src/features/street/streetData'
import {shape,feature} from '../src/core/geo'

function model(level:unknown){
  const ring=(m:number)=>[[-m,-m],[m,-m],[m,m],[-m,m],[-m,-m]].map(([x,y])=>[200000+x,600000+y])
  return feature(shape({type:'MultiPolygon',coordinates:[ [ring(8),ring(3).reverse()] ]}),
    {buld_nm:'사거리',gro_flo_co:level,bd_mgt_sn:'private-ref'})
}
test('브이월드 건물의 외곽선과 안뜰을 보존하고 층수만 사용하며 누락된 높이를 구분한다',()=>{
  const plan=toBuildings([model('06'),model('0')],[127,38])
  expect(plan[0].rings.length).toBe(2)
  expect(plan[0].rings[0]).toHaveLength(4)
  expect(plan[0].floors).toBe(6)
  expect(plan[0].height).toBeCloseTo(19.2)
  expect(plan[1].height).toBeNull()
  expect(JSON.stringify(plan)).not.toContain('private-ref')
  for(const v of [null,undefined,-1,'62m',100000,'1.4',true])expect(toBuildings([model(v)],[127,38])[0].floors).toBeNull()
  expect(()=>streetBox([90,130])).toThrow()
  expect(streetBox([127,38])).toMatch(/^BOX\(/)
  expect(()=>toBuildings([model(1)],[128,38])).toThrow()
})
test('가상 보행 경로가 건물과 겹치지 않고 방향 전환 때 위치가 이어진다',()=>{
  const rows=toBuildings([model(3)],[127,38])
  const paths=walkingPaths(rows)
  expect(paths.length).toBeGreaterThan(1)
  for(const p of paths)for(let i=0;i<50;i++){
    const a=poseAt(p,i*.25),b=poseAt(p,i*.25+.005)
    expect(Math.abs(a.x)>8||Math.abs(a.z)>8).toBe(true)
    expect(Math.hypot(b.x-a.x,b.z-a.z)).toBeLessThan(.015)
  }
})

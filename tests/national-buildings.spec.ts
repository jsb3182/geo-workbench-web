import {expect,test} from '@playwright/test'
import {xy,type XY} from '../src/core/geo'
import {basin,terrainPoints} from '../src/features/flood/floodModel'
import {nationalBuildings} from '../src/features/street/nationalBuildings'

const points=terrainPoints([127,38])
const key='1270-380',index={[key]:'f'.repeat(64)}
const ring=(...vertices:XY[])=>[...vertices,vertices[0]].flatMap(([x,z])=>
  xy([200000+x,600000-z]).map(v=>Math.round(v*1e6)))
const rect=(x:number,z:number,w:number,h:number)=>ring([x,z],[x+w,z],[x+w,z+h],[x,z+h])
const outer=rect(-30,-30,60,60),hole=rect(-8,-8,16,16)
const load=(data:unknown)=>nationalBuildings(points,index,async()=>data)

test('교차하는 네 타일에서 한 건물은 한 번만 투영하고 안뜰을 침수 가능 영역으로 남긴다',async()=>{
  const keys=['1269-379','1269-380','1270-379','1270-380']
  const tiles=Object.fromEntries(keys.map(k=>[k,index[key]]))
  const calls:string[]=[]
  const buildings=await nationalBuildings(points,tiles,async k=>{
    calls.push(k)
    return [[13,12.5,3,[outer,hole]]]
  })
  expect(calls.sort()).toEqual(keys)
  expect(buildings).toHaveLength(1)
  const [building]=buildings
  expect(building).toMatchObject({height:12.5,registered:true,floors:3,name:'OSM 건물'})
  expect(building.rings.map(r=>r.length)).toEqual([4,4])
  expect(building.rings[0][1][0]).toBeCloseTo(30,0)
  expect(building.rings[0][1][1]).toBeCloseTo(-30,0)
  const {blocked,size}=basin(new Float64Array(points.length),buildings)
  expect(blocked[40*size+40]).toBe(0)
  expect(blocked[40*size+45]).toBe(1)
})

test('모서리가 모두 밖이어도 구역을 가로지르거나 덮는 건물만 포함하고 추정 높이를 구분한다',async()=>{
  const buildings=await load([
    [1,0,5,[rect(-200,-90,400,10)]],
    [2,0,0,[rect(-220,-220,440,440)]],
    [3,0,0,[rect(-240,-240,480,480),rect(-210,-210,420,420)]],
    [4,0,0,[rect(190,-120,10,10)]],
    [5,0,0,[ring([145,-200],[210,-145],[210,-200])]],
  ])
  expect(buildings).toHaveLength(2)
  expect(buildings[0]).toMatchObject({height:16,floors:5,registered:false})
  expect(buildings[1]).toMatchObject({height:6,floors:null,registered:false})
})

test('자료 없는 격자는 요청하지 않고 조회 실패와 구분한다',async()=>{
  const fail=async()=>{throw Error('타일 조회 실패')}
  expect(await nationalBuildings(terrainPoints([127,37.5]),{'1300-390':index[key]},fail)).toEqual([])
  expect(await load([])).toEqual([])
  await expect(nationalBuildings(points,index,fail)).rejects.toThrow('타일 조회 실패')
  await expect(nationalBuildings([],index,fail)).rejects.toThrow(/범위/)
  const bad=points.slice()
  bad[0]=[130,35]
  await expect(nationalBuildings(bad,index,fail)).rejects.toThrow(/범위/)
})

test('잘못된 속성, 좌표, 퇴화·열린 고리, 지나친 복잡도와 충돌하는 번호를 거부한다',async()=>{
  for(const data of [null,{},[[]],[[0,0,0,[outer]]],[[1,0,1.5,[outer]]],[[1,1001,0,[outer]]],
    [[1,0,0,[]]],[[1,0,0,[outer.slice(0,-2)]]],[[1,0,0,[outer.map(v=>v+.25)]]],
    [[1,0,0,[ring([0,0],[0,-1],[0,-2])]]],[[1,0,0,[rect(0,-10,900,10)]]],
    [[1,0,0,[outer,rect(90,-20,5,5)]]],[[1,0,0,Array(41).fill(outer)]],
    [[1,0,0,[Array(2402).fill(0)]]],[[1,0,0,[outer]],[1,12,2,[outer]]],
    Array.from({length:1000},(_,i)=>[i+1,0,0,[outer]])]){
    await expect(load(data)).rejects.toThrow(/건물/)
  }
})

import {expect,test} from '@playwright/test'
import {xy,type XY} from '../src/core/geo'
import {basin,terrainPoints} from '../src/features/flood/floodModel'
import {facadeBands} from '../src/features/street/heightEvidence'
import {nationalBuildings} from '../src/features/street/nationalBuildings'

test('외벽 줄 수는 모델 표현에만 쓰고 알 수 없는 실제 층수는 유지한다',()=>{
  const row={rings:[],name:'표본',height:15.4,heightSource:'satellite' as const,floors:null}
  expect(facadeBands(row)).toBe(5)
  expect(row.floors).toBeNull()
  expect(facadeBands({...row,heightSource:undefined})).toBeNull()
  expect(facadeBands({...row,floors:3})).toBe(3)
  expect(facadeBands({...row,height:2})).toBeNull()
})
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

test('공개 외곽의 속성이 다른 건물로 옮겨가지 않고 높이 기록·층수·위성·가정을 구별한다',async()=>{
  const data=[
    [1,0,0,[rect(190,-70,12,12)],1,10.5],
    [2,15.8,3,[rect(20,-70,12,12)],0,0],
    [3,0,4,[rect(40,-70,12,12)],2,0],
    [4,0,0,[rect(60,-70,12,12)],1,9.7],
    [5,0,0,[rect(80,-70,12,12)],1,0],
    [6,0,0,[rect(100,-70,12,12)],0,2],
    [7,0,0,[rect(120,-70,12,12)],2,300],
  ]
  const buildings=await nationalBuildings(points,index,async()=>data,2)
  expect(buildings).toHaveLength(6)
  expect(buildings[0]).toMatchObject({footprint:'osm',name:'OSM 건물',heightSource:'record',height:15.8,registered:true,floors:3})
  expect(buildings[1]).toMatchObject({footprint:'overture',name:'Overture 건물',heightSource:'floors',height:12.8,registered:false,floors:4})
  expect(buildings[2]).toMatchObject({footprint:'eastAsia',name:'동아시아 공개 건물',heightSource:'satellite',height:9.7,registered:false,floors:null})
  expect(buildings[3]).toMatchObject({footprint:'eastAsia',heightSource:'assumed',height:6,registered:false})
  expect(buildings[4]).toMatchObject({footprint:'osm',heightSource:'satellite',height:2,registered:false})
  expect(buildings[5]).toMatchObject({footprint:'overture',heightSource:'satellite',height:300,registered:false})
  expect((await load([[1,0,0,[outer]]]))[0]).toMatchObject({footprint:'osm',heightSource:'assumed',height:6})
})

test('타일 버전 혼용, 출처 코드·위성 높이 오류와 충돌하는 높이 근거는 거부한다',async()=>{
  const v1=[1,0,0,[outer]],v2=[...v1,1,5.1]
  await expect(load([v2])).rejects.toThrow(/건물/)
  await expect(nationalBuildings(points,index,async()=>[v1,v2],2)).rejects.toThrow(/건물/)
  await expect(nationalBuildings(points,{},async()=>[],3)).rejects.toThrow(/건물/)
  for(const row of [
    ...[-1,1.5,3,undefined,null,'1',false].map(v=>[...v1,v,0]),
    ...[-1,1.9,2.01,300.1,NaN,Infinity,undefined,null,'6',false].map(v=>[...v1,1,v]),
    [1,9.1,0,[outer],0,3.4],[1,0,1,[outer],2,3.4],[...v2,3],
  ])await expect(nationalBuildings(points,index,async()=>[row],2)).rejects.toThrow(/건물/)
})

test('공개 외곽을 침수 장애물로 쓰되 위성 추정 높이는 지붕 도형을 바꾸지 않는다',async()=>{
  const tiles={...index,'1269-379':index[key]}
  const read=(estimate:number)=>nationalBuildings(points,tiles,async()=>[[1,0,0,[outer,hole],1,estimate]],2)
  const a=await read(3.2),b=await read(75)
  expect(a).toHaveLength(1)
  const dem=new Float64Array(points.length).fill(18)
  const field=basin(dem,a,true)
  expect(field.blocked[40*field.size+45]).toBe(1)
  expect(field.blocked[40*field.size+40]).toBe(0)
  expect(basin(dem,b,true).blocked).toEqual(field.blocked)
  await expect(nationalBuildings(points,tiles,async k=>[[1,0,0,[outer,hole],k===key?1:2,6]],2)).rejects.toThrow(/건물/)
})

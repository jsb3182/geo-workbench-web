import {expect,test} from '@playwright/test'
import {mock} from 'node:test'
import TinyQueue from 'tinyqueue'
import type {XY} from '../src/core/geo'
import {pathBetween,pathsFrom,prepareRoutes,type RoadOutcome} from '../src/features/roads/publicGraph'

// 위도 1/100000도 간격의 가상 노드와 방향별 길이(0.1m)로 공개 도로망 형식을 만든다.
const at=(y:number):XY=>[127,(3700000+y)/1e5]
function graph(ys:number[],links:[number,number,number][]){
  const offsets=[0],to:number[]=[],weights:number[]=[]
  for(let i=0;i<ys.length;i++){
    for(const [from,dest,weight] of links)if(from===i){to.push(dest);weights.push(weight)}
    offsets.push(to.length)
  }
  return new Uint32Array([ys.length,links.length,...ys.map(()=>12700000),...ys.map(y=>3700000+y),...offsets,...to,...weights])
}
const g=graph([0,200,400,600,2000],[[0,1,2000],[0,2,9000],[1,2,2000],[2,3,2000]])
const error=(message:string)=>({error:expect.stringContaining(message)})

test('고립된 도로 옆의 공통 출발점은 묶음·순서와 무관하고 근거리의 1/4 제한을 지킨다',()=>{
  const g=graph([0,-5,40,...Array.from({length:13},(_,i)=>200+i*40)],[
    [0,1,60],...Array.from({length:13},(_,i):[number,number,number]=>[i+2,i+3,1800])
  ])
  const solve=prepareRoutes(g)
  const targets=[at(200),at(680)]
  const first=solve(at(0),targets,true)
  expect(first).toEqual(targets.map(()=>expect.objectContaining({startGap:44,alternateStart:true})))
  expect(solve(at(0),targets.slice().reverse(),true)).toEqual(first.slice().reverse())
  expect(solve(at(0),[at(680)],true)).toEqual([first[1]])
  expect(solve(at(0),[at(90)],true)).toEqual([error('연결된 자동차 경로')])
  expect(solve(at(0),[at(-5)],false)[0]).toMatchObject({meters:6,startGap:0})
})

test('격자 경계 부근과 같은 거리의 노드에서도 색인과 전수 탐색이 일치한다',()=>{
  const ys=[-2800,-2510,-2500,-2490,-3,3,2498,2501,2503,2900]
  const roads=graph(ys,ys.slice(1).map((_,i)=>[i,i+1,120]))
  const indexed=prepareRoutes(roads)
  for(const y of [-2501,-2500,-2499,0,2499,2500,2501]){
    const targets=[at(-2800),at(0),at(2502),at(2900),at(11000)]
    for(const fixed of [true,false])expect(indexed(at(y),targets,fixed)).toEqual(pathsFrom(roads,at(y),targets,fixed))
  }
})
test('후보 비교는 첫 출발점에 연결되지 않은 도로를 더 짧은 경로로 제시하지 않는다',()=>{
  const disconnected=graph([0,-90,500,-540],[[0,2,5560],[1,3,5000]])
  const targets=[at(500),at(-540)]
  const compare=pathsFrom(disconnected,at(0),targets,true)
  expect(compare).toEqual([{meters:556,line:[at(0),at(500)],startGap:0,endGap:0},error('연결된 자동차 경로')])
  expect(pathsFrom(disconnected,at(0),[at(-540)],true)).toEqual([compare[1]])
  expect(pathBetween(disconnected,at(0),at(-540))).toMatchObject({startGap:100,meters:500})
})


test('방향·우회 경로·입력 순서를 지키고 연결 실패는 목적지별로 구분한다',()=>{
  const targets=[600,0,2000,200,8000,400,600].map(at)
  const outcomes=pathsFrom(g,at(0),targets)
  expect(outcomes).toEqual([
    {meters:600,line:[0,200,400,600].map(at),startGap:0,endGap:0},
    error('같은 도로 노드'),error('연결된 자동차 경로'),expect.objectContaining({meters:200}),
    error('1.5 km'),expect.objectContaining({meters:400}),outcomes[0]
  ])
  const single=targets.map((b):RoadOutcome=>{
    try{return pathBetween(g,at(0),b)}catch(e){return {error:(e as Error).message}}
  })
  expect(outcomes).toEqual(single)
  expect(()=>pathBetween(g,at(600),at(0))).toThrow('연결된 자동차 경로')
  expect(pathsFrom(g,at(8000),[at(0),at(200)])).toEqual([error('1.5 km'),error('1.5 km')])
})

test('출발과 도착의 대체 노드는 각각 직선거리 1/4 안에서만 선택한다',()=>{
  const starts=graph([0,54,160,240],[[1,2,1200],[1,3,2000]])
  expect(pathsFrom(starts,at(0),[at(240),at(160)])).toEqual([
    {meters:200,line:[54,240].map(at),startGap:60,endGap:0},error('연결된 자동차 경로')
  ])
  const ends=graph([0,160,214,400,454],[[0,2,1200],[0,4,2000]])
  expect(pathsFrom(ends,at(0),[at(160),at(400)])).toEqual([
    error('연결된 자동차 경로'),{meters:200,line:[0,454].map(at),startGap:0,endGap:60}
  ])
})

test('더 짧은 대체 경로보다 가까운 출발·도착 노드를 우선한다',()=>{
  const roads=graph([0,10,300,320,550,575],[[0,2,5000],[0,3,1000],[0,5,1300],[1,4,200]])
  expect(pathsFrom(roads,at(0),[at(300),at(550)])).toEqual([
    {meters:500,line:[0,300].map(at),startGap:0,endGap:0},
    {meters:130,line:[0,575].map(at),startGap:0,endGap:28}
  ])
})

test('검색 반경 1.5km와 대체 후보 간격 180m, 후보 12곳의 경계값을 유지한다',()=>{
  const roads=graph([0,2000],[[0,1,750]])
  expect(pathsFrom(roads,at(0),[at(3348),at(3349)])).toEqual([
    expect.objectContaining({endGap:1499}),error('1.5 km')
  ])
  const gaps=graph([0,162,163,1000,1500],[[1,3,2000],[2,4,2500]])
  expect(pathsFrom(gaps,at(0),[at(1000),at(1500)])).toEqual([
    expect.objectContaining({startGap:180}),error('연결된 자동차 경로')
  ])
  const many=graph([...Array.from({length:13},(_,i)=>i),1000],[[12,13,100]])
  expect(pathsFrom(many,at(0),[at(1000)])).toEqual([error('연결된 자동차 경로')])
})

test('대체 연결점이 출발점과 같을 때에도 0m 결과를 만들지 않는다',()=>{
  const roads=graph([90,100,3000],[[2,1,100]])
  expect(pathsFrom(roads,at(0),[at(100)])).toEqual([error('같은 도로 노드')])
  expect(()=>pathBetween(roads,at(0),at(100))).toThrow('같은 도로 노드')
})

test('목적지는 아홉 곳까지 받고 손상된 그래프는 개별 실패로 숨기지 않는다',()=>{
  expect(pathsFrom(g,at(0),[])).toEqual([])
  expect(pathsFrom(g,at(0),Array(9).fill(at(200)))).toHaveLength(9)
  expect(()=>pathsFrom(g,at(0),Array(10).fill(at(200)))).toThrow('9')
  const base=graph([0,200,400],[[0,1,200],[1,2,300]])
  for(const [index,value] of [[0,0],[8,1],[10,0],[11,1],[13,3],[15,0]]){
    const bad=base.slice()
    bad[index]=value
    expect(()=>pathsFrom(bad,at(0),[at(200)])).toThrow('도로망')
  }
  expect(()=>pathsFrom(base.slice(1),at(0),[at(200)])).toThrow('도로망')
})

test('도착지가 여럿이어도 같은 출발 노드에서 탐색을 반복하지 않는다',()=>{
  const roads=graph([0,10,20,600,1000],[[0,1,100],[1,3,4000],[2,4,7000]])
  const push=mock.method(TinyQueue.prototype,'push')
  try{
    const result=pathsFrom(roads,at(0),[at(600),at(1000),at(600)])
    expect(result).toEqual([
      {meters:410,line:[0,10,600].map(at),startGap:0,endGap:0},
      {meters:700,line:[20,1000].map(at),startGap:22,endGap:0},result[0]
    ])
    // 1번 노드는 0번에서 이미 탐색했으므로 0번과 2번에서만 거리 0으로 시작한다.
    const starts=push.mock.calls.map(c=>c.arguments[0]).filter(v=>v.d===0)
    expect(starts.map(v=>v.i)).toEqual([0,2])
  }finally{push.mock.restore()}
})

test('비어 있거나 잘못된 좌표가 다른 목적지의 결과에 섞이지 않는다',()=>{
  const invalid:XY[]=[new Array(2) as XY,[NaN,37],[127,Infinity]]
  expect(pathsFrom(g,at(0),[...invalid,at(200)])).toEqual([
    error('1.5 km'),error('1.5 km'),error('1.5 km'),expect.objectContaining({meters:200})
  ])
})

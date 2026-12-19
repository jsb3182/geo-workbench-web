import {expect,test} from '@playwright/test'
import type {XY} from '../src/core/geo'
import {enrichBuildings} from '../src/features/street/officialBuildings'
import type {Building} from '../src/features/street/streetData'

const rect=(x:number,y=0,w=10,h=10):XY[]=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h]]
const base=(x=0):Building=>({name:'동아시아 공개 건물',rings:[rect(x)],floors:null,height:6,registered:false,footprint:'eastAsia',heightSource:'assumed'})
const official=(x=0):Building=>({name:'가상복합센터',road:'가상로',approved:'2020-01-02',area:100,rings:[rect(x)],height:11.5,registered:true,floors:3})

test('검증된 면적비 70%부터 원래 외곽과 이름을 유지하고 공식 높이만 보완한다',()=>{
  const originals=[base(),{...base(20),heightSource:'satellite' as const,height:15.1}]
  const updates=[{...official(),rings:[rect(0,0,7)]},{...official(20),rings:[rect(20,0,6.99)]}]
  const snapshot=structuredClone([originals,updates])
  const data=enrichBuildings(originals,updates,true)
  expect(data).toEqual([{...originals[0],official:'integrated',heightSource:'record',registered:true,height:11.5,floors:3},originals[1]])
  expect([originals,updates]).toEqual(snapshot)
})

test('양방향이 일대일로 겹치지 않거나 다른 공식 외곽과 겹치면 보완하지 않는다',()=>{
  const a=base(),b=base(9)
  expect(enrichBuildings([a,b],[official()],true)).toEqual([a,b])
  expect(enrichBuildings([a],[official(),official(9)],true)).toEqual([a])
  expect(enrichBuildings([],[official(),official(9)],true)).toEqual([])
  expect(enrichBuildings([a],[official(1.9)],true)).toEqual([a])
})

test('공개 등록 높이는 보존하고 층수만 있던 건물에는 등록 높이를 우선한다',()=>{
  const fixed:Building={...base(),height:14,registered:true,heightSource:'record'}
  const levels:Building={...base(20),floors:2,height:6.4,heightSource:'floors'}
  const sat:Building={...base(40),height:7.5,heightSource:'satellite'}
  const data=enrichBuildings([fixed,levels,sat],[official(),official(20),{...official(40),registered:false,height:9.6}],true)
  expect(data[0]).toEqual(fixed)
  expect(data[1]).toMatchObject({height:11.5,registered:true,heightSource:'record',official:'integrated'})
  expect(data[2]).toMatchObject({height:3*3.2,registered:false,heightSource:'floors',official:'integrated'})
  expect(enrichBuildings([sat],[{...official(40),floors:null,height:null,registered:false}],true)).toEqual([sat])
})

test('도로명주소는 층수만 사용하고 새 건물의 개인정보·비공개 속성을 배제한다',()=>{
  const address=[official(),{...official(30),floors:null}]
  const [a,b]=enrichBuildings([base()],address,false)
  expect(a).toMatchObject({name:'동아시아 공개 건물',height:3*3.2,floors:3,official:'address',footprint:'eastAsia',heightSource:'floors',registered:false})
  expect(b).toEqual({name:'국토부 건물',rings:[rect(30)],height:6,floors:null,official:'address',footprint:'address',heightSource:'assumed',registered:false})
  expect(JSON.stringify([a,b])).not.toMatch(/가상|approved|area|road/)
})

test('안뜰 안의 독립 건물과 구역을 가로지르는 건물을 추가하고 외부·접점은 빼낸다',()=>{
  const courtyard={...base(),rings:[rect(-30,-30,60,60),rect(-15,-15,30,30)]}
  const result=enrichBuildings([courtyard],[official(),{...official(),rings:[rect(-200,60,400,10)]},official(160),official(200)],true)
  expect(result).toHaveLength(3)
  expect(result[0]).toEqual(courtyard)
  expect(result[1]).toMatchObject({name:'국토부 건물',footprint:'integrated',official:'integrated',height:11.5,heightSource:'record',registered:true})
  expect(result[2].rings).toEqual([rect(-200,60,400,10)])
  expect(enrichBuildings([], [{...official(),rings:[rect(-200,-200,400,400),rect(-180,-180,360,360)]}],true)).toEqual([])
})

test('도형 처리 실패, 범위 이탈, 개수와 정점 한도 초과가 기존 건물을 훼손하지 않는다',()=>{
  const input=[base()]
  for(const rings of [[],[rect(1150)],[[[1,1],[3,3],[1,3],[3,1]]],[[[NaN,0],[0,1],[1,2]]],[Array(1201).fill([0,0])]] as XY[][][]){
    expect(enrichBuildings(input,[official(),{...official(20),rings}],true)).toEqual(input)
  }
  expect(enrichBuildings(input,Array(1000).fill(official()),true)).toEqual(input)
  expect(enrichBuildings(Array(999).fill(base()),[official(30)],true)).toHaveLength(999)
  const many=Array.from({length:999},(_,i)=>({...base(),rings:[rect(-150+(i%35)*7,-150+Math.floor(i/35)*7,2,2)]}))
  expect(enrichBuildings(many,[official(120)],true)).toHaveLength(999)
})

test('벽만 맞닿은 외곽은 중복으로 보지 않고 3만 정점을 모두 채우면 추가를 중단한다',()=>{
  const touching=enrichBuildings([base()],[official(),official(10)],true)
  expect(touching).toHaveLength(2)
  expect(touching[0].heightSource).toBe('record')
  expect(touching[1].footprint).toBe('integrated')
  const crowded=Array.from({length:25},(_,i)=>({
    ...base(),rings:[Array.from({length:1199},(_,j):XY=>{
      const angle=j*2*Math.PI/1199
      return [-130+i*8+Math.cos(angle),-40+Math.sin(angle)]
    })]
  }))
  expect(enrichBuildings(crowded,[official(90)],true)).toEqual(crowded)
})

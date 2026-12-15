import {test,expect} from '@playwright/test'
import {addPoint,pointLines,placeLabels,type Point} from '../src/features/flood/floodPoints'
import {calculate} from '../src/features/flood/floodModel'
import {practiceDistrict} from '../src/features/flood/floodPractice'

test('같은 칸과 건물을 거부하고 3곳에서 빈 번호만 다시 사용한다',()=>{
  const blocked=Uint8Array.of(0,1,0,0,0)
  const start:Point[]=[{id:1,cell:0}]
  for(const k of [-1,.5,5,NaN,Infinity])expect(addPoint(start,k,blocked)).toMatch(/지면/)
  expect(addPoint(start,0,blocked)).toMatch(/이미/)
  expect(addPoint(start,1,blocked)).toMatch(/건물/)
  const two=addPoint(start,2,blocked) as Point[]
  const three=addPoint(two,3,blocked) as Point[]
  expect(three).toEqual([...start,{id:2,cell:2},{id:3,cell:3}])
  expect(addPoint(three,4,blocked)).toMatch(/3곳/)
  expect(addPoint(three.filter(p=>p.id!==2),4,blocked)).toEqual([...start,{id:2,cell:4},{id:3,cell:3}])
  expect(start).toHaveLength(1)
})

test('지점별 수심은 선택한 강우 조건의 같은 시각 격자와 일치한다',()=>{
  const {field}=practiceDistrict()
  const result=calculate(field,{rain:80,duration:60,loss:10},{rain:0,duration:120,loss:10})
  const points:Point[]=[{id:1,cell:3240},{id:3,cell:3251}]
  const a=pointLines(points,result,'a'),b=pointLines(points,result,'b')
  expect(a.map(l=>l.name)).toEqual(['1','3'])
  expect(a[0].values).not.toEqual(a[1].values)
  for(const [i,p] of points.entries()){
    expect(a[i].values).toEqual(result.frames.map(f=>f.depth[p.cell]))
    expect(b[i].values).toEqual(Array(91).fill(0))
    expect(b[i].wet).toHaveLength(0)
  }
  expect(()=>pointLines(points,result,'change')).toThrow()
  expect(()=>pointLines(points,{...result,comparison:undefined},'b')).toThrow()
})

test('가까운 지점의 번호가 겹치지 않고 화면 밖 지점은 지도에 남지 않는다',()=>{
  for(const y of [0,10,87,178]){
    const labels=placeLabels([1,2,3].map(id=>({id,x:1,y})),320,180)
    expect(labels).toHaveLength(3)
    for(const [i,p] of labels.entries()){
      expect(p.left).toBeGreaterThanOrEqual(12)
      expect(p.top).toBeGreaterThanOrEqual(12)
      expect(p.top).toBeLessThanOrEqual(168)
      for(const q of labels.slice(i+1))expect(Math.hypot(p.left-q.left,p.top-q.top)).toBeGreaterThanOrEqual(24)
    }
  }
  const corner=[{id:1,x:33,y:37},{id:2,x:1,y:63},{id:3,x:1,y:0}]
  const crowded=placeLabels(corner,320,180)
  expect(crowded).toHaveLength(3)
  for(const p of crowded.slice(0,2))expect(Math.hypot(p.left-crowded[2].left,p.top-crowded[2].top)).toBeGreaterThanOrEqual(24)
  expect(placeLabels([{id:2,x:-1,y:50},{id:3,x:0,y:181}],320,180)).toHaveLength(0)
})

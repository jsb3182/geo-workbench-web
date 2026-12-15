import {expect,test} from '@playwright/test'
import {indoorExample,readIndoor,readIndoorFile} from '../src/features/street/indoorData'

const box=(x=127,y=37,w=.0001)=>[[x,y],[x+w,y],[x+w,y+w],[x,y+w],[x,y]]
function feature(level:unknown,indoor='room',coordinates:unknown=[box()],type='Polygon'){
  return {type:'Feature',properties:{level,indoor,name:'시험실',extra:'저장 안 함'},geometry:{type,coordinates}}
}
const plan=(...features:unknown[])=>({type:'FeatureCollection',features})
test('층을 숫자로 정렬하고 하나의 층에 복수 구역과 층 이름을 연결한다',()=>{
  const entry=feature('0','corridor')
  const floors=readIndoor(plan(feature(10),feature(-1,'stairs'),entry,
    {...feature(0),properties:{level:0,'level:ref':'안내층',name:'안내실',indoor:'room'}},feature(2)))
  expect(floors.map(f=>[f.level,f.title])).toEqual([[-1,'지하 1층'],[0,'안내층'],[2,'3층'],[10,'11층']])
  expect(floors[1].rooms.map(r=>r.kind)).toEqual(['통로','일반실'])
  expect(floors[1].rooms[1].name).toBe('안내실')
  expect(JSON.stringify(floors)).not.toContain('저장 안 함')
})
test('구멍과 여러 면을 보존하고 실내 구역 이름의 위치는 구멍을 피한다',()=>{
  const inner=box(127.00003,37.00003,.00004)
  const room=readIndoor(plan(feature(0,'room',[[box(),inner],[box(127.0005)]],'MultiPolygon')))[0].rooms[0]
  expect(room.geometry.type).toBe('MultiPolygon')
  expect(room.geometry.coordinates).toHaveLength(2)
  expect(room.bounds[2]).toBeCloseTo(127.0006,7)
  const [x,y]=room.anchor
  expect(x>127.00003&&x<127.00007&&y>37.00003&&y<37.00007).toBeFalsy()
})
test('층을 유추하지 않고 손상된 도형 또는 잘못된 좌표계가 하나라도 있으면 전체를 거부한다',()=>{
  for(const level of [null,undefined,true,'',[],' ',Infinity,'1;2','2층',{},'1e100'])
    expect(()=>readIndoor(plan(feature(0),feature(level)))).toThrow()
  for(const invalid of [feature(1,'room',[box().slice(0,-1)]),feature(1,'stairs',[box(900000)]),
    feature(1,'room',[box(35,127)]),feature(1,'room',[box(127,37,0)]),feature(1,'room',[]),
    feature(1,'room',[[[127,37],[127.01,37.01],[127,37.01],[127.01,37],[127,37]]]),
    feature(1,'room',[[127,37]],'LineString'),null,{}])
    expect(()=>readIndoor(plan(feature(0),invalid))).toThrow()
  expect(()=>readIndoor({...plan(feature(0)),crs:{type:'name',properties:{name:'EPSG:5186'}}})).toThrow()
  expect(()=>readIndoor(plan())).toThrow()
})
test('자료 크기와 층·구역·정점 한도를 넘기면 표시하지 않는다',async()=>{
  expect(()=>readIndoor(plan(...Array(1001).fill(feature(0))))).toThrow()
  expect(()=>readIndoor(plan(...Array.from({length:81},(_,i)=>feature(i))))).toThrow()
  expect(()=>readIndoor(plan(feature(0,'room',[Array(50001).fill([127,37])])))).toThrow()
  await expect(readIndoorFile(new File([new Uint8Array(2*1024*1024+1)],'과다.geojson'))).rejects.toThrow(/2MB/)
  await expect(readIndoorFile(new File(['손상'],'실내.geojson'))).rejects.toThrow()
  const floors=await readIndoorFile(new File([JSON.stringify(plan(feature(0)))],'실내.geojson'))
  expect(floors[0].title).toBe('1층')
})
test('합성 문화시설은 별도 세 층을 제공하며 어떤 층에도 실제 장소 자료를 요구하지 않는다',()=>{
  const floors=indoorExample()
  expect(floors.map(f=>f.title)).toEqual(['지하 1층','1층','2층'])
  expect(floors.every(f=>f.rooms.length>3)).toBe(true)
})

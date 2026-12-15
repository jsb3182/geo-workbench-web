import {test,expect} from '@playwright/test'
import type {Polygon} from 'geojson'
import {inspect} from '../src/features/snap/snapEngine'
import type {Layer,Surface} from '../src/features/snap/snap'

function face(points:number[][]):Polygon{
  return {type:'Polygon',coordinates:[points.map(([x,y])=>[200000+x,600000+y])]}
}
function box(x=0,y=0){
  return face([[x,y],[x+10,y],[x+10,y+10],[x,y+10],[x,y]])
}
function compare(a:Surface,b:Surface,sync=false,maxPairs=Infinity){
  const layers:Layer[]=[a,b].map((g,i)=>({name:String(i),crs:'5186',source:{size:0},faces:[g]}))
  return inspect(layers,'between',sync,()=>{},maxPairs)
}
const bent=face([[0,0],[10,0],[9.97,5],[10,10],[0,10],[0,0]])
const straight=box(10)

test('공유 경계 중간의 어긋난 정점을 입력 순서와 무관하게 한 번만 검출하고 기준선을 고정한다',()=>{
  for(const [a,b,area] of [[bent,straight,100],[straight,bent,100.15]] as const){
    const r=compare(a,b)
    expect(r.report.pairs).toBe(1)
    expect(r.report.findings.map(f=>f.type)).toEqual(['정점 불일치'])
    const d=r.preview(0)
    expect(d.reference).toEqual(b)
    expect(d.before).toEqual(a)
    expect(d.afterArea).toBeCloseTo(area,6)
    expect(d.after).not.toEqual(a)
    expect(r.preview(0)).toEqual(d)
  }
})

test('동기화는 반대쪽 정점도 보정하고 일치하는 두 면은 오류로 표시하지 않는다',()=>{
  const r=compare(bent,straight,true)
  expect(r.report.findings.map(f=>f.type)).toEqual(['정점 불일치'])
  expect(r.preview(0).originalReference).toEqual(straight)
  expect(r.preview(0).reference).not.toEqual(straight)
  expect(compare(box(),straight).report.findings).toEqual([])
})

test('기준선 투영으로 사라지는 면은 보정하지 않는다',()=>{
  const thin=face([[10,0],[9.97,5],[10,10],[10,0]])
  const r=compare(thin,straight)
  expect(r.report.findings.map(f=>f.type)).toEqual(['보정 불가'])
  expect(r.preview(0).after).toEqual(thin)
  expect(r.preview(0).reference).toEqual(straight)
})

test('수평과 수직 모두 정확히 5cm까지 보정하고 1마이크로미터 초과 시에는 유지한다',()=>{
  for(const sync of [false,true])for(const [dx,dy] of [[1,0],[0,1]]){
    for(const gap of [0.05,0.050001]){
      const r=compare(box(),box(dx*(10+gap),dy*(10+gap)),sync)
      const inside=gap===0.05
      expect(r.report.findings.map(f=>f.type)).toEqual(inside?['틈새','정점 불일치']:['틈새'])
      expect(r.preview(0).afterArea).toBeCloseTo(inside?100.5:100,6)
    }
  }
})

test('양 끝이 닿은 경계의 중앙 10cm 틈은 입력 순서와 링 방향에 관계없이 실제 단면으로 표시한다',()=>{
  const notch=face([[0,0],[0,10],[10,10],[9.9,5],[10,0],[0,0]])
  for(const [a,b] of [[notch,straight],[straight,notch]])for(const sync of [false,true]){
    const r=compare(a,b,sync)
    expect(r.report.findings.map(f=>f.type)).toEqual(['틈새'])
    expect(r.report.findings[0].distance).toBeCloseTo(0.1,6)
    const d=r.preview(0)
    expect(d.after).toEqual(a)
    expect(d.reference).toEqual(b)
    expect(d.focus.type).toBe('LineString')
    if(d.focus.type==='LineString')expect(d.focus.coordinates).toEqual(expect.arrayContaining([[200009.9,600005],[200010,600005]]))
  }
})

test('모서리만 40cm 가까운 면은 틈새로 세지 않고 실제 마주 보는 경계의 폭은 유지한다',()=>{
  for(const corner of [box(10.4,10),box(10.24,10.32)]){
    for(const [a,b] of [[box(),corner],[corner,box()]]){
      const r=compare(a,b)
      expect(r.report.pairs).toBe(1)
      expect(r.report.findings).toEqual([])
    }
  }
  for(const gap of [0.03,0.4,0.5]){
    const r=compare(box(),box(10+gap,2))
    const found=r.report.findings.filter(f=>f.type==='틈새')
    expect(found).toHaveLength(1)
    expect(found[0].distance).toBeCloseTo(gap,6)
  }
})

test('중첩된 면과 정확히 맞닿는 면에서 별도 틈새를 만들지 않는다',()=>{
  const types=compare(box(),box(9.9)).report.findings.map(f=>f.type)
  expect(types).toContain('중첩')
  expect(types).not.toContain('틈새')
  expect(compare(box(),box(10,10)).report.findings).toEqual([])
  expect(compare(box(),box(10)).report.findings).toEqual([])
})

test('다중 면에서 가까운 모서리 대신 실제로 마주 본 경계의 폭을 구한다',()=>{
  const multi=(a:Polygon,b:Polygon):Surface=>({type:'MultiPolygon',coordinates:[a.coordinates,b.coordinates]})
  const left=multi(box(),box(100))
  const right=multi(box(10.24,10.32),box(110.45))
  for(const [a,b] of [[left,right],[right,left]]){
    const r=compare(a,b)
    expect(r.report.findings.map(f=>f.type)).toEqual(['틈새'])
    expect(r.report.findings[0].distance).toBeCloseTo(0.45,6)
    const line=r.preview(0).focus
    expect(line.type).toBe('LineString')
    if(line.type==='LineString')expect(line.coordinates.every(([x])=>x>=200110)).toBe(true)
  }
})

test('비교 후보 한도가 있을 때만 초과를 알리고 같은 면 쌍은 한 번만 센다',()=>{
  expect(()=>compare(box(),straight,false,0)).toThrow(/비교.*초과/)
  expect(compare(box(),straight,false,1).report.pairs).toBe(1)
  expect(compare(box(),box(20),false,0).report.pairs).toBe(0)
})

import {test,expect} from '@playwright/test'
import type {Polygon} from 'geojson'
import {inspect} from '../src/snapEngine'
import type {Layer} from '../src/snap'

function face(points:number[][]):Polygon{
  return {type:'Polygon',coordinates:[points.map(([x,y])=>[200000+x,600000+y])]}
}
function box(x=0,y=0){
  return face([[x,y],[x+10,y],[x+10,y+10],[x,y+10],[x,y]])
}
function compare(a:Polygon,b:Polygon,sync=false){
  const layers:Layer[]=[a,b].map((g,i)=>({name:String(i),crs:'5186',source:{size:0},faces:[g]}))
  return inspect(layers,'between',sync,()=>{})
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

import {test,expect} from '@playwright/test'
import {distanceBands,comparisonLayer} from '../src/features/analysis/layerIntersection'
import {groupBands} from '../src/features/analysis/bandGroups'
import {compareBands} from '../src/features/analysis/bandSelection'
import type {Layer,Surface} from '../src/features/snap/snap'
import proj4 from 'proj4'

const ring=(x:number,w:number,y=2,h=4)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]].map(([a,b])=>[200000+a,600000+b])
const box=(...args:Parameters<typeof ring>):Surface=>({type:'Polygon',coordinates:[ring(...args)]})
function make(...faces:Surface[]):Layer{
  return {name:'원본이름제외',crs:'5186',xyOnly:true,source:{size:100},faces,
    rows:[{values:{}},...faces.map((_,face)=>({face,values:{지목:['=2+2','대','=2+2','선택밖'][face],개인:'원본값제외'}}))]}
}
const a=make(box(0,10,0,10))
const b=make(box(-3,2),box(10,4),{type:'MultiPolygon',coordinates:[[ring(-3,1)],[ring(12,1)]]},box(-7,1))
function sample(target=b,scope=1){
  const {stats,bands}=distanceBands({layer:a},{layer:target},[2,4,8])
  const report=groupBands(stats,target.rows!,'지목')
  const pick=compareBands(stats,report,['=2+2','','대'].map(v=>report.groups.findIndex(g=>g.value===v)),scope)!
  return {pick,target,bands:bands.layer,clip:false,labels:false}
}
test('그룹 번호와 원본 행, 엑셀 면적을 유지하고 원본 값은 명시적으로 선택한 경우에만 포함한다',()=>{
  const task=sample()
  const full=comparisonLayer(task)
  expect(full.rows!.map(r=>[r.values.group_no,r.values.row_b,r.values.area_m2,r.values.overlap_m2,r.values.ratio_pct]))
    .toEqual([[1,2,8,4,50],[1,4,8,8,100],[3,3,16,8,50]])
  expect(full.faces).toEqual([b.faces[0],b.faces[2],b.faces[1]])
  expect(JSON.stringify(full)).not.toMatch(/원본|선택밖|지목|개인|=2\+2|group_value/)
  const labeled=comparisonLayer({...task,labels:true})
  expect(labeled.rows![0].values).toMatchObject({group_value:'=2+2',value_type:'문자',from_m:2,to_m:4})
  expect(JSON.stringify(labeled)).not.toMatch(/원본|선택밖|지목|개인/)
  expect(task.pick.count).toBe(3)
})
test('교차 경계는 조각이 떨어져도 원본 행당 하나이며 전체 구간에서 내부 구간선을 합친다',()=>{
  const cut=comparisonLayer({...sample(),clip:true})
  expect(cut.crs).toBe('5186')
  expect(cut.rows!.map(r=>[r.values.source_m2,r.values.area_m2,r.values.overlap_m2])).toEqual([[8,4,4],[8,8,8],[16,8,8]])
  expect(cut.faces[1].coordinates).toHaveLength(2)
  const all=comparisonLayer({...sample(b,-1),clip:true})
  expect(all.rows).toHaveLength(3)
  expect(all.rows!.map(r=>r.values.area_m2)).toEqual([8,8,16])
  expect(all.faces[0].coordinates).toHaveLength(1)
  expect(all.rows![0].values).toMatchObject({from_m:0,to_m:8})
})
test('경위도 원본은 그대로 보존하고 잘라낸 면은 미터 좌표계로 저장한다',()=>{
  const target=make(box(-3,2),box(10,4))
  target.crs='4326'
  for(const g of target.faces)if(g.type==='Polygon')g.coordinates[0]=g.coordinates[0].map(p=>proj4('EPSG:5186','EPSG:4326',p))
  const task=sample(target)
  const full=comparisonLayer(task)
  expect(full.crs).toBe('4326')
  expect(full.faces).toEqual(target.faces)
  const cut=comparisonLayer({...task,clip:true})
  expect(cut.crs).toBe('5186')
  expect(cut.rows![0].values.area_m2).toBeCloseTo(4,4)
})
test('구간과 원본이 달라지거나 결과가 비었거나 계산 한도를 넘으면 저장하지 않는다',()=>{
  const run=()=>({...sample(),clip:true})
  const stale=run()
  stale.bands.rows[1].values.from_m=1
  expect(()=>comparisonLayer(stale)).toThrow()
  const invalid=run()
  invalid.pick.groups[0].rows[0].area=9
  expect(()=>comparisonLayer(invalid)).toThrow()
  const swapped=run()
  swapped.pick.groups[0].rows[0].overlap+=1
  swapped.pick.groups[0].rows[1].overlap-=1
  expect(()=>comparisonLayer(swapped)).toThrow()
  expect(()=>comparisonLayer(sample(b,2))).toThrow()
  expect(()=>comparisonLayer(run(),{pairs:1})).toThrow(/한도/)
  expect(()=>comparisonLayer(run(),{vertices:4})).toThrow(/한도/)
})
test('전체 구간은 여러 필지에 같은 띠를 반복해 합치지 않고 한도까지 처리한다',()=>{
  const count=180
  const target=make(...Array.from({length:count},()=>box(-3,2)))
  for(const r of target.rows!)r.values.지목='대'
  const {stats,bands}=distanceBands({layer:a},{layer:target},[1,2,3,4,5])
  const pick=compareBands(stats,groupBands(stats,target.rows!,'지목'),[0],-1)!
  const task={pick,bands:bands.layer,target,clip:true,labels:false}
  const out=comparisonLayer(task,{features:count,pairs:count})
  expect(out.rows).toHaveLength(count)
  expect(out.rows!.every(r=>r.values.area_m2===8)).toBe(true)
  expect(()=>comparisonLayer(task,{features:count-1})).toThrow()
  expect(()=>comparisonLayer(task,{pairs:count-1})).toThrow(/한도/)
})

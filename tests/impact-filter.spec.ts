import {test,expect} from '@playwright/test'
import {unzipSync,strFromU8} from 'fflate'
import {impactFilter,filterSheet,type ImpactCriteria} from '../src/features/analysis/impactFilter'
import {impactWorkbook} from '../src/features/analysis/impactWorkbook'
import type {AnalysisSheet} from '../src/features/snap/snapLayers'
import type {SourceRow,Surface} from '../src/features/snap/snap'

const criteria=(a='',r='',any=false)=>impactFilter(a,r,any).filter!
function row(row_b:number,area_m2:number,overlap_m2:number,face:number):SourceRow{
  return {face,values:{row_b,area_m2,overlap_m2,ratio_pct:overlap_m2*100/area_m2,
    coverage:area_m2===overlap_m2?'covered':'partial',zone:'ring',distance_m:2,비공개:'=원본속성제외()'}}
}
const rows=[row(2,100,29,0),row(4,100,28.99999,1),row(5,20,10,2),row(9,200,45,3)]
const faces:Surface[]=rows.map((_,i)=>({type:'MultiPolygon',coordinates:[[[[i,0],[i+1,0],[i,1],[i,0]]]]}))
const sheet:AnalysisSheet={mode:'partial',title:'부분 포함 결과',index:11,color:'#992567',shown:false,transparency:30,area:420,
  rows:faces.map((geometry,id)=>({type:'Feature',geometry,id,properties:{}})),
  layer:{name:'부분 포함',xyOnly:true,crs:'5186',source:{size:0},rows,faces,vertices:16}}
const selected=(f:ImpactCriteria)=>filterSheet(sheet,f)?.layer.rows?.map(r=>r.values.row_b)??[]

test('최솟값을 포함하고 표시 반올림 전 면적과 비율로 한 조건 또는 두 조건을 비교한다',()=>{
  expect(selected(criteria())).toEqual([2,4,5,9])
  expect(selected(criteria('29'))).toEqual([2,9])
  expect(selected(criteria('','29'))).toEqual([2,5])
  expect(selected(criteria('29','29'))).toEqual([2])
  expect(selected(criteria('29','29',true))).toEqual([2,5,9])
  expect(selected(criteria('','50',true))).toEqual([5])
  expect(selected(criteria('0','100'))).toEqual([])
  expect(selected(criteria('0','0'))).toHaveLength(4)
})
test('잘못된 숫자나 허용 범위 초과를 미입력으로 처리하지 않는다',()=>{
  for(const value of ['-1','1,000','1e3','NaN','Infinity','12%',' ','1.2.3','99999999999999999999']){
    expect(impactFilter(value,'',false).filter).toBeUndefined()
    expect(impactFilter('',value,true).error).toBeTruthy()
  }
  expect(impactFilter('','100.001',false).error).toContain('100')
  expect(criteria('.5','10.1')).toEqual({minArea:.5,minRatio:10.1,any:false})
})
test('선별 후 도형과 지도 번호를 다시 맞추고 원본 행과 투명도를 보존한다',()=>{
  const s=filterSheet(sheet,criteria('30'))!
  expect(s.layer.rows).toEqual([{...rows[3],face:0}])
  expect(s.layer.faces).toEqual([faces[3]])
  expect(s.rows[0]).toEqual({...sheet.rows[3],id:0})
  expect(s.area).toBe(200)
  expect(s.layer.vertices).toBe(4)
  expect([s.shown,s.transparency]).toEqual([false,30])
  expect(sheet.rows[3].id).toBe(3)
  expect(sheet.layer.rows![3].face).toBe(3)
  expect(filterSheet(sheet,criteria('','100'))).toBeUndefined()
})
test('엑셀은 행 번호순의 숫자·백분율과 선별 기준만 저장하고 수식과 원본 속성을 제외한다',()=>{
  const bytes=impactWorkbook([rows[3],rows[0]],criteria('29','20'),true)
  const book=unzipSync(bytes)
  const text=(path:string)=>strFromU8(book['xl/'+path+'.xml'])
  expect(text('workbook')).toContain('영향권 필지')
  expect(text('workbook')).toContain('선별 기준')
  const list=text('worksheets/sheet1')
  expect(list).toContain('autoFilter ref="A1:H3"')
  expect(list).toContain('state="frozen"')
  expect(list).toMatch(/r="A2"[^>]*><v>2<\/v>/)
  expect(list).toMatch(/r="E2"[^>]*><v>0\.29<\/v>/)
  expect(text('styles')).toContain('%')
  expect(text('worksheets/sheet2')).toContain('모두 충족')
  for(const data of Object.values(book))expect(strFromU8(data)).not.toMatch(/원본속성제외|<f[ >]|externalLink|TargetMode="External"/)
  expect(()=>impactWorkbook([],criteria(),true)).toThrow(/필지/)
  expect(()=>impactWorkbook([{values:{...rows[0].values,area_m2:'=12'}}],criteria(),true)).toThrow(/필지/)
})

test('두 조건 중 하나만 쓰거나 100%에 근접한 부분 포함 행을 거를 때 빈 조건과 표시 오차를 구분한다',()=>{
  expect(selected(criteria('29','',true))).toEqual([2,9])
  const partial=row(12,100,99.999999,0)
  partial.values.ratio_pct=100
  const near={...sheet,layer:{...sheet.layer,rows:[partial]}}
  expect(filterSheet(near,criteria('','100'))).toBeUndefined()
  expect(filterSheet(near,criteria('','99.99'))?.layer.rows![0].values.row_b).toBe(12)
  const single=unzipSync(impactWorkbook([rows[0]],criteria('','29',true),false))
  expect(strFromU8(single['xl/worksheets/sheet2.xml'])).toContain('입력한 조건만')
  expect(strFromU8(single['xl/worksheets/sheet1.xml'])).toContain('필지별')
})

test('웹 한도인 2만 행까지 원본 행 순서와 엑셀의 필터 범위를 유지한다',()=>{
  const input=Array.from({length:20000},(_,i)=>row(20000-i,100,29,i))
  const bytes=impactWorkbook(input,criteria('50','29',true),true)
  const files=unzipSync(bytes)
  const xml=strFromU8(files['xl/worksheets/sheet1.xml'])
  expect(xml).toContain('autoFilter ref="A1:H20001"')
  expect(xml).toContain('r="A20001" s="0"><v>20000</v>')
  expect(strFromU8(files['xl/worksheets/sheet2.xml'])).toContain('하나 이상')
  expect(()=>impactWorkbook([...input,rows[0]],criteria(),true)).toThrow(/필지/)
})

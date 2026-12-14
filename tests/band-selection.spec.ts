import {test,expect} from '@playwright/test'
import {strFromU8,unzipSync} from 'fflate'
import {groupBands} from '../src/bandGroups'
import {bandSelection,parcelPackage,parcelWorkbook} from '../src/bandSelection'
import type {BandStats} from '../src/distanceBands'
import type {Layer,Surface} from '../src/snap'

const stats:BandStats={
  checked:5,sources:1,overlap:30,multiple:1,
  bands:[{from:0,to:10,count:3,area:100,overlap:18},{from:10,to:20,count:2,area:200,overlap:12}],
  rows:[[2,10,6,4],[4,10,0,8],[5,30,10,0],[6,8,2,0]].map(([row,area,...hits])=>({row,area,hits}))
}
const faces:Surface[]=Array.from({length:5},(_,x)=>({type:'Polygon',coordinates:[[[x,0],[x+1,0],[x+1,1],[x,0]]]}))
const layer:Layer={name:'비공개',source:{size:1},crs:'5186',faces,xyOnly:true,
  rows:[null,'=2+2','선택밖','=2+2',1,'1'].map((지목,i)=>({face:i?i-1:undefined,values:{지목,미선택:'원본값제외'}}))}
const report=groupBands(stats,layer.rows!,'지목')
const select=(index:number,scope:number)=>bandSelection(stats,report,index,scope)

test('그룹과 구간에 맞는 원본 행만 고르고 전체 합계와 숫자·문자 구분을 유지한다',()=>{
  const all=select(0,-1)!
  expect(all).toMatchObject({from:0,to:20,count:2,overlap:18,field:'지목',value:'=2+2',kind:'문자'})
  expect(all.rows.map(r=>[r.row,r.overlap])).toEqual([[2,10],[4,8]])
  expect(select(0,0)?.rows.map(r=>r.row)).toEqual([2])
  expect(select(0,1)?.rows.map(r=>[r.row,r.overlap])).toEqual([[2,4],[4,8]])
  expect(select(1,-1)?.rows[0].row).toBe(5)
  expect(select(2,-1)?.rows[0].row).toBe(6)
  expect(select(1,1)).toBeUndefined()
  expect(select(-1,-1)).toBeUndefined()
  expect(select(0,2)).toBeUndefined()
  expect(stats.overlap).toBe(30)
  expect(stats.rows[0].hits).toEqual([6,4])
})
test('선택한 필지 경계만 원본 순서로 연결하고 속성 및 빈 도형을 내보내지 않는다',()=>{
  const set=select(0,1)!
  const out=parcelPackage(set,layer)
  expect(out.faces).toEqual([faces[0],faces[2]])
  expect(out.rows!.map(r=>[r.face,r.values.row_b,r.values.ratio_pct])).toEqual([[0,2,40],[1,4,80]])
  expect(out.rows![1].values).toMatchObject({from_m:10,to_m:20,n_parcels:2,area_m2:10,overlap_m2:8})
  expect(JSON.stringify(out)).not.toMatch(/미선택|원본값제외|비공개|=2\+2/)
  expect(()=>parcelPackage(set,{...layer,rows:[]})).toThrow(/원본/)
  expect(()=>parcelPackage({...set,count:1},layer)).toThrow()
  expect(layer.rows![3].face).toBe(2)
})
test('선택 엑셀에는 선택 범위와 고유 필지 수를 명시하고 값은 문자로 저장한다',()=>{
  const set=select(0,1)!
  const book=unzipSync(parcelWorkbook(set))
  const xml=(name:string)=>strFromU8(book['xl/'+name+'.xml'])
  expect(xml('workbook')).toMatch(/선택 필지.*선택 기준/)
  expect(xml('worksheets/sheet1')).toContain('autoFilter ref="A1:D3"')
  expect(xml('worksheets/sheet1')).toMatch(/r="D2"[^>]*><v>0.4<\/v>/)
  expect(xml('worksheets/sheet2')).toContain('고유 필지 수')
  expect(xml('worksheets/sheet2')).toContain('10~20 m')
  expect(xml('worksheets/sheet2')).toContain('=2+2')
  for(const data of Object.values(book))expect(strFromU8(data)).not.toMatch(/<f[ >]|externalLink|원본값제외|선택밖/)
  expect(()=>parcelWorkbook({...set,rows:[]})).toThrow()
  expect(()=>parcelWorkbook({...set,overlap:13})).toThrow()
  expect(()=>parcelWorkbook({...set,rows:[set.rows[0],set.rows[0]],overlap:8})).toThrow()
})

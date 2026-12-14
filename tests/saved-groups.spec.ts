import {test,expect} from '@playwright/test'
import {unzipSync,zipSync,strFromU8,strToU8} from 'fflate'
import {comparisonWorkbook,type BandComparison} from '../src/bandSelection'
import {restoreGroups} from '../src/savedGroups'
import {checkGroupBook} from '../src/groupCheck'
import type {Layer,Surface} from '../src/snap'

function fixture(labels=false,clip=false){
  const box=(x:number,w:number):Surface=>({type:'Polygon',coordinates:[[[x,600000],[x+w,600000],[x+w,600004],[x,600004],[x,600000]]]})
  const entries=[[3,9,16,8],[1,2,8,4],[3,5,8,8]]
  const layer:Layer={name:'예제',source:{size:1},crs:'5186',xyOnly:true,
    faces:entries.map((e,i)=>box(200000+10*i,e[clip?3:2]/4)),
    rows:entries.map(([group_no,row_b,source_m2,overlap_m2],face)=>({face,values:{
      group_no,row_b,from_m:2,to_m:4,source_m2,overlap_m2,ratio_pct:100*overlap_m2/source_m2,area_m2:clip?overlap_m2:source_m2,
      ...(labels?{group_value:group_no===1?'=2+2':'대',value_type:'문자'}:{})
    }}))}
  const groups=[1,2,3].map(no=>{
    const rows=entries.filter(e=>e[0]===no).map(([,row,area,overlap])=>({row,area,overlap})).sort((a,b)=>a.row-b.row)
    return {field:'지목',value:no===1?'=2+2':no===2?'선택만':'대',kind:'문자',slot:no-1,from:2,to:4,all:false,
      count:rows.length,rows,overlap:rows.reduce((v,r)=>v+r.overlap,0)}
  })
  const pick:BandComparison={count:3,overlap:20,groups}
  return {layer,bytes:comparisonWorkbook(pick)}
}
function change(bytes:Uint8Array,from:string,to:string,n=2){
  const parts=unzipSync(bytes),key='xl/worksheets/sheet'+n+'.xml'
  const xml=strFromU8(parts[key])
  expect(xml).toContain(from)
  parts[key]=strToU8(xml.replace(from,to))
  return zipSync(parts)
}
test('그룹 번호가 떨어져 있어도 원본 행과 도형 순서를 구분하고 전체·교차 저장 면적을 복원한다',async()=>{
  for(const clip of [false,true]){
    const {layer,bytes}=fixture(false,clip)
    const saved=restoreGroups(layer)
    expect(saved).toMatchObject({count:3,area:clip?20:32,overlap:20,from:2,to:4})
    expect(saved.groups.map(g=>[g.no,g.count,g.overlap])).toEqual([[1,1,4],[3,2,16]])
    expect(saved.records.map(r=>[r.no,r.row])).toEqual([[3,9],[1,2],[3,5]])
    expect((await checkGroupBook(saved,bytes)).count).toBe(0)
    expect(JSON.stringify(saved)).not.toMatch(/지목|=2\+2|선택만/)
  }
  expect(restoreGroups(fixture(true).layer).groups[0]).toMatchObject({label:'=2+2',kind:'문자'})
})
test('그룹 경계와 면적·거리·중복 행을 검증하고 자료 일부만으로 집계하지 않는다',()=>{
  for(const patch of [{area_m2:10},{source_m2:0},{row_b:2},{group_no:9},{to_m:5},{ratio_pct:51},{overlap_m2:NaN}]){
    const {layer}=fixture()
    Object.assign(layer.rows![0].values,patch)
    expect(()=>restoreGroups(layer)).toThrow()
  }
  const {layer}=fixture(true)
  layer.rows![0].values.group_value='다른 이름'
  expect(()=>restoreGroups(layer)).toThrow()
  const moved=fixture()
  moved.layer.faces[0]=moved.layer.faces[1]
  expect(()=>restoreGroups(moved.layer)).toThrow(/도형/)
})
test('엑셀의 누락·중복·다른 그룹·면적·비율·거리 차이를 원본 행별로 구분한다',async()=>{
  const {layer,bytes}=fixture()
  const saved=restoreGroups(layer)
  for(const [before,after,reason,n] of [
    ['<v>9</v>','<v>5</v>','중복',2],['<v>9</v>','<v>99</v>','엑셀 누락',2],
    ['<v>9</v>','<v>99</v>','공간자료 누락',2],['<v>3</v>','<v>2</v>','그룹',2],
    ['<v>16</v>','<v>17</v>','면적',2],['<v>0.5</v>','<v>0.4</v>','비율',2],
    ['<v>4</v>','<v>6</v>','거리',3],['<v>20</v>','<v>21</v>','합계',1]
  ] as const){
    const result=await checkGroupBook(saved,change(bytes,before,after,n))
    expect(result.count).toBeGreaterThan(0)
    expect(result.issues.join(' ')).toContain(reason)
  }
})
test('수식·매크로·과도한 행과 손상된 비교 문서는 일치로 표시할 수 없다',async()=>{
  const {layer,bytes}=fixture()
  const saved=restoreGroups(layer)
  const macro=zipSync({...unzipSync(bytes),'xl/vbaProject.bin':new Uint8Array([1])})
  for(const file of [macro,change(bytes,'<v>9</v>','<f>8+1</f><v>9</v>'),change(bytes,'r="B2"','r="B20002"'),new Uint8Array([0])]){
    await expect(checkGroupBook(saved,file)).rejects.toThrow()
  }
})
test('2만 건 비교 엑셀도 행 순서와 무관하게 대조하며 오류 목록의 화면 크기를 제한한다',async()=>{
  test.setTimeout(60000)
  const rows=Array.from({length:20000},(_,i)=>({row:i+1,area:4,overlap:2}))
  const group={slot:0,field:'지목',kind:'문자',value:'대',from:2,to:4,all:false,rows,count:20000,overlap:40000}
  const bytes=comparisonWorkbook({groups:[group],count:group.count,overlap:group.overlap})
  const saved={from:2,to:4,count:20000,area:80000,overlap:40000,groups:[{no:1,count:20000,area:80000,overlap:40000}],
    records:rows.map(r=>({no:1,row:r.row,source:r.area,overlap:r.overlap})).reverse()}
  expect(await checkGroupBook(saved,bytes)).toEqual({count:0,issues:[]})
  const small=fixture()
  const mismatch=await checkGroupBook(saved,small.bytes)
  expect(mismatch.count).toBeGreaterThan(19990)
  expect(mismatch.issues).toHaveLength(10)
})

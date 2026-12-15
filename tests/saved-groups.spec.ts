import {test,expect} from '@playwright/test'
import {unzipSync,zipSync,strFromU8,strToU8} from 'fflate'
import {comparisonWorkbook,type BandComparison} from '../src/features/analysis/bandSelection'
import {restoreGroups} from '../src/features/review/savedGroups'
import {checkGroupBook,issueWorkbook} from '../src/features/review/groupCheck'
import readXlsxFile from 'read-excel-file/universal-single-thread'
import type {Layer,Surface} from '../src/features/snap/snap'

function fixture(labels=false,clip=false,firstLabel='=2+2'){
  const box=(x:number,w:number):Surface=>({type:'Polygon',coordinates:[[[x,600000],[x+w,600000],[x+w,600004],[x,600004],[x,600000]]]})
  const entries=[[3,9,16,8],[1,2,8,4],[3,5,8,8]]
  const layer:Layer={name:'예제',source:{size:1},crs:'5186',xyOnly:true,
    faces:entries.map((e,i)=>box(200000+10*i,e[clip?3:2]/4)),
    rows:entries.map(([group_no,row_b,source_m2,overlap_m2],face)=>({face,values:{
      group_no,row_b,from_m:2,to_m:4,source_m2,overlap_m2,ratio_pct:100*overlap_m2/source_m2,area_m2:clip?overlap_m2:source_m2,
      ...(labels?{group_value:group_no===1?firstLabel:'대',value_type:'문자'}:{})
    }}))}
  const groups=[1,2,3].map(no=>{
    const rows=entries.filter(e=>e[0]===no).map(([,row,area,overlap])=>({row,area,overlap})).sort((a,b)=>a.row-b.row)
    return {field:'지목',value:no===1?firstLabel:no===2?'선택만':'대',kind:'문자',slot:no-1,from:2,to:4,all:false,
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
    expect(result.issues.map(i=>i.kind).join(' ')).toContain(reason)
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
test('2만 건 비교 엑셀도 행 순서와 무관하게 대조하며 오류 전체를 저장한다',async()=>{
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
  expect(mismatch.issues).toHaveLength(mismatch.count)
  const xml=strFromU8(unzipSync(issueWorkbook(mismatch.issues))['xl/worksheets/sheet1.xml'])
  expect(xml.match(/<row /g)).toHaveLength(mismatch.count+1)
  expect(xml).toContain('<v>20000</v>')
})

test('누락 방향에 따라 엑셀 위치와 원본 행에 연결된 도형을 구별해 검토표로 저장한다',async()=>{
  const {layer,bytes}=fixture(true)
  const saved=restoreGroups(layer)
  // 원본 9행은 지도 파일의 첫 도형이지만 엑셀에서는 네 번째 행이다.
  const changed=change(bytes,'<v>9</v>','<v>99</v>')
  const {issues}=await checkGroupBook(saved,changed)
  expect(issues).toEqual([
    {kind:'공간자료 누락',sheet:'선택 필지',excelRow:4,row:99,group:3},
    {kind:'엑셀 누락',sheet:'선택 필지',row:9,group:3,face:0}
  ])
  const output=issueWorkbook(issues)
  const file=unzipSync(output)
  const xml=strFromU8(file['xl/worksheets/sheet1.xml'])
  expect(xml).toContain('<autoFilter ref="A1:F3"/>')
  expect(Object.values(file).map(p=>strFromU8(p)).join('')).not.toMatch(/=2\+2|선택만|지목|200000|600000|<f\b|hyperlink/i)
  const [sheet]=await readXlsxFile(output)
  expect(sheet.sheet).toBe('대조 오류')
  expect(sheet.data[0]).toEqual(['오류 유형','비교 시트','엑셀 행','원본 행','그룹 번호','지도 이동'])
  expect(sheet.data.slice(1).map(r=>r.map(v=>v??''))).toEqual([
    ['공간자료 누락','선택 필지',4,99,3,'불가'],['엑셀 누락','선택 필지','',9,3,'가능']
  ])
})
test('원본 행 번호가 길어도 검토표에서 유지하고 임의의 기준 항목 이름은 제외한다',async()=>{
  const {layer,bytes}=fixture()
  const id='1234567890123456'
  const changed=change(change(bytes,'<v>9</v>','<v>'+id+'</v>'),'시작(m)','@임의항목',3)
  const {issues}=await checkGroupBook(restoreGroups(layer),changed)
  expect(issues).toHaveLength(3)
  const [report]=await readXlsxFile(issueWorkbook(issues))
  expect(report.data.find(row=>row[0]==='공간자료 누락')?.[3]).toBe(id)
  expect(JSON.stringify(report.data)).not.toContain('@임의항목')
})
test('중복 행을 뒤로 옮겨도 잘못된 면적과 비율을 빠뜨리지 않는다',async()=>{
  const {layer,bytes}=fixture()
  const duplicate=change(bytes,'<v>9</v>','<v>5</v>')
  const {issues}=await checkGroupBook(restoreGroups(layer),duplicate)
  expect(issues.filter(i=>i.row===5).map(i=>i.kind)).toEqual(['엑셀 중복','면적 다름','비율 다름'])
})
test('오차 범위 안이라도 음수 면적과 100%를 넘긴 비율은 거부한다',async()=>{
  const {layer,bytes}=fixture()
  const over=change(bytes,'r="E3" s="2"><v>1</v>','r="E3" s="2"><v>1.0000005</v>')
  const saved=restoreGroups(layer)
  expect((await checkGroupBook(saved,over)).issues.map(i=>i.kind)).toEqual(['비율 다름'])
  saved.records[0].overlap=1e-8
  const negative=change(bytes,'r="D4" s="0"><v>8</v>','r="D4" s="0"><v>-0.0000001</v>')
  expect((await checkGroupBook(saved,negative)).issues.map(i=>i.kind)).toContain('면적 다름')
})
test('엑셀의 밑줄과 코드 모양 문자열을 그대로 돌려받는다',async()=>{
  const label='지목_x0041_/_x005F_'
  const {bytes}=fixture(false,false,label)
  const [summary]=await readXlsxFile(bytes)
  expect(summary.data[1][1]).toBe(label)
})
test('그룹 합계 행이 중간으로 옮겨져도 원래 그룹별 대조를 유지한다',async()=>{
  const {layer,bytes}=fixture()
  const parts=unzipSync(bytes),key='xl/worksheets/sheet1.xml'
  const xml=strFromU8(parts[key])
  parts[key]=strToU8(xml.replace(/<row r="[45]">.*?<\/row>/g,row=>
    row.replace(/r="([A-E]?)([45])"/g,(_,c,n)=>'r="'+c+(9-Number(n))+'"'))
    .replace(/(<row r="5">.*?<\/row>)(<row r="4">.*?<\/row>)/,'$2$1'))
  expect((await checkGroupBook(restoreGroups(layer),zipSync(parts))).issues).toEqual([])
})
test('교차 필지가 없는 빈 그룹의 면적은 정확히 0이어야 한다',async()=>{
  const {layer,bytes}=fixture()
  const saved=restoreGroups(layer)
  for(const amount of ['-0.0000001','0.0000001']){
    const changed=change(bytes,'r="E3" s="0"><v>0</v>','r="E3" s="0"><v>'+amount+'</v>',1)
    expect((await checkGroupBook(saved,changed)).issues.map(i=>i.kind)).toEqual(['그룹 합계 다름'])
  }
})
test('중복과 잘못된 그룹도 지도 도형이 있으면 원본 행으로 연결하고 합계 오류는 연결하지 않는다',async()=>{
  const {layer,bytes}=fixture()
  const saved=restoreGroups(layer)
  const duplicate=await checkGroupBook(saved,change(bytes,'<v>9</v>','<v>5</v>'))
  expect(duplicate.issues[0]).toMatchObject({kind:'엑셀 중복',row:5,excelRow:4,face:2})
  const badGroup=await checkGroupBook(saved,change(bytes,'r="A2" s="0"><v>1','r="A2" s="0"><v>99'))
  expect(badGroup.issues).toEqual([{kind:'그룹 번호 오류',row:2,excelRow:2,face:1,group:1,sheet:'선택 필지'}])
  const total=await checkGroupBook(saved,change(bytes,'<v>20</v>','<v>21</v>',1))
  expect(total.issues).toEqual([{kind:'선택 합계 다름',sheet:'그룹 비교',excelRow:5}])
  const range=await checkGroupBook(saved,change(bytes,'<v>4</v>','<v>6</v>',3))
  expect(range.issues).toEqual([{kind:'끝 거리 다름',sheet:'선택 기준',excelRow:5}])
})

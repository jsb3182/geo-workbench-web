import {expect,test} from '@playwright/test'
import {strFromU8,strToU8,unzipSync,zipSync} from 'fflate'
import {checkedBook,fileLimit} from '../src/features/table/tableIO'
import {workbook} from '../src/features/table/tableReport'
import {missingHistoryWorkbook} from '../src/features/review/historyWorkbook'
import {readHistoryBook} from '../src/features/review/historyBookReader'

const header=['회차','변화','항목','건수','원본 행']
const columns=['회차','변화','오류 유형','건수','비교 시트','원본 행','그룹 번호','지도 이동']
const item=[2,'지속','원본 99행',1,99]
const detail=[2,'지속','공간자료 누락',1,'선택 필지',99,1,'불가']
function report(summary=[item],details=[detail]){
  return workbook([
    {title:'도형 없음',widths:[10,16,48,12,21],rows:[header,...summary]},
    {title:'오류 상세',widths:[10,16,32,12,16,21,14,14],rows:[columns,...details]}
  ])
}

test('저장한 도형 없음 엑셀에서 긴 행 번호와 원본 행 없는 오류를 구분한다',async()=>{
  const row=Number.MAX_SAFE_INTEGER
  const bytes=missingHistoryWorkbook({round:2,state:'지속',tracks:[
    {row,events:[{round:2,item:{sheet:'선택 필지',kind:'공간자료 누락',state:'지속',row,count:2}}]},
    {events:[{round:2,item:{sheet:'그룹 비교',kind:'그룹 합계 다름',state:'지속',group:2,count:3}}]}
  ]})
  expect(await readHistoryBook(bytes)).toEqual({
    summary:[
      {round:2,state:'지속',title:'원본 '+row+'행',count:2,row},
      {round:2,state:'지속',title:'그룹 비교 / 2번 그룹 / 그룹 합계 다름',count:3}
    ],
    details:[
      {round:2,state:'지속',sheet:'선택 필지',kind:'공간자료 누락',row,count:2},
      {round:2,state:'지속',sheet:'그룹 비교',kind:'그룹 합계 다름',group:2,count:3}
    ]
  })
})

test('빈 시트와 중복·다른 회차·유형·0건을 임의로 보정하지 않고 넘긴다',async()=>{
  expect(await readHistoryBook(report([],[]))).toEqual({summary:[],details:[]})
  const {summary,details}=await readHistoryBook(report([item,item],[[1,'해결',detail[2],0,...detail.slice(4)]]))
  expect(summary).toHaveLength(2)
  expect(summary[0]).toEqual(summary[1])
  expect(details).toEqual([{round:1,state:'해결',sheet:'선택 필지',kind:'공간자료 누락',count:0,row:99,group:1}])
})

test('시트 중간에 비운 행은 누락으로 대조할 수 있도록 실제 항목만 반환한다',async()=>{
  const bytes=report([item,[],[2,'지속','원본 101행',1,101]],[detail])
  const {summary}=await readHistoryBook(bytes)
  expect(summary.map(entry=>entry.row)).toEqual([99,101])
})

test('다른 시트와 열, 손상된 입력, 정밀도가 불확실한 원본 번호, 유효하지 않은 집계를 거부한다',async()=>{
  const invalid=[
    workbook([{title:'도형 없음',rows:[header]}]),
    workbook([{title:'도형 없음',rows:[columns]},{title:'오류 상세',rows:[header]}]),
    new Uint8Array([0]),new Uint8Array(fileLimit+1),
    report([[21,...item.slice(1)]]),report([[1,'기타',...item.slice(2)]]),
    report([[...item.slice(0,3),-1,99]]),report([[...item.slice(0,3),1.5,99]]),
    report([item],[[...detail.slice(0,6),0,'불가']]),
    ...[0,1e15,'9007199254740992','1e2'].map(row=>report([[...item.slice(0,4),row]]))
  ]
  for(const bytes of invalid)await expect(readHistoryBook(bytes)).rejects.toThrow()
})

test('수식과 매크로·외부 링크, 최대 행 수나 열 범위를 넘는 파일을 차단한다',async()=>{
  const parts=unzipSync(report())
  const sheet='xl/worksheets/sheet2.xml'
  const change=(from:string,to:string)=>zipSync({...parts,[sheet]:strToU8(strFromU8(parts[sheet]).replace(from,to))})
  for(const bytes of [
    change('<v>1</v>','<f>1</f><v>1</v>'),change('r="A2"','r="A100002"'),change('r="H2"','r="I2"'),
    change('<v>1</v>','<v>1.00000000000000001</v>'),
    zipSync({...parts,'xl/worksheets/sheet3.xml':parts[sheet]}),
    zipSync({...parts,'xl/vbaProject.bin':strToU8('검사')}),
    zipSync({...parts,'xl/externalLinks/externalLink1.xml':strToU8('<externalLink/>')}),
    zipSync({...parts,'xl/worksheets/_rels/sheet1.xml.rels':strToU8('<Relationships><Relationship TargetMode="External"/></Relationships>')})
  ])await expect(readHistoryBook(bytes)).rejects.toThrow()
})

test('이력의 두 시트에서 10만 항목을 다시 읽고 기존 표와 대조 파일의 제한은 유지한다',async()=>{
  test.setTimeout(90000)
  const size=100000
  const bytes=missingHistoryWorkbook({round:20,state:'확인 필요',tracks:Array.from({length:size},(_,i)=>({
    row:i+1,events:[{round:20,item:{sheet:'선택 필지',kind:'공간자료 누락',row:i+1,state:'확인 필요',count:1}}]
  }))})
  expect(()=>checkedBook(bytes)).toThrow()
  expect(()=>checkedBook(bytes,true)).toThrow()
  const {summary,details}=await readHistoryBook(bytes)
  expect(summary).toHaveLength(size)
  expect(details).toHaveLength(size)
  expect(details.at(-1)?.row).toBe(size)
})

import {test,expect} from '@playwright/test'
import readXlsxFile from 'read-excel-file/universal-single-thread'
import {strFromU8,unzipSync} from 'fflate'
import {historyWorkbook} from '../src/features/review/historyWorkbook'
import {trackRevision,type HistoryItem,type Revision} from '../src/features/review/revisionHistory'

const counts={지속:0,재발:0,신규:0,해결:0,'확인 필요':0}
const empty:Revision={total:0,counts,items:[]}
const repeated:HistoryItem={state:'지속',kind:'엑셀 중복',count:2,sheet:'선택 필지',row:1234567890123456,group:1,face:0}
const fixed:HistoryItem={state:'해결',kind:'그룹 합계 다름',count:1,sheet:'그룹 비교',group:2}

test('회차별 현재 오류와 변화 건수를 구분하고 중복 건수와 긴 원본 행 번호를 보존한다',async()=>{
  const [summary,details]=await readXlsxFile(historyWorkbook([
    {total:2,counts:{...counts,지속:2,해결:1},items:[repeated,fixed]},
    {total:5,counts:{...counts,지속:2,재발:1,신규:1,'확인 필요':1},items:[
      repeated,{...fixed,state:'재발'},
      {state:'신규',kind:'선택 기준 누락 · 끝(m)',count:1,sheet:'선택 기준'},
      {state:'확인 필요',kind:'원본 행 번호 오류',count:1,sheet:'선택 필지'}
    ]}
  ]))
  expect(summary.sheet).toBe('회차 요약')
  expect(summary.data).toEqual([
    ['회차','현재 오류','지속','재발','신규','해결','확인 필요'],
    [1,2,2,0,0,1,0],[2,5,2,1,1,0,1]
  ])
  expect(details.sheet).toBe('오류 이력')
  expect(details.data).toEqual([
    ['회차','변화','오류 유형','건수','비교 시트','원본 행','그룹 번호','지도 이동'],
    [1,'지속','엑셀 중복',2,'선택 필지','1234567890123456',1,'가능'],
    [1,'해결','그룹 합계 다름',1,'그룹 비교',null,2,'불가'],
    [2,'지속','엑셀 중복',2,'선택 필지','1234567890123456',1,'가능'],
    [2,'재발','그룹 합계 다름',1,'그룹 비교',null,2,'불가'],
    [2,'신규','선택 기준 누락 · 끝(m)',1,'선택 기준',null,null,'불가'],
    [2,'확인 필요','원본 행 번호 오류',1,'선택 필지',null,null,'불가']
  ])
})

test('오류 없는 회차도 요약하고 이력이 없거나 20회·누적 10만 항목을 넘으면 저장하지 않는다',async()=>{
  const [summary,detail]=await readXlsxFile(historyWorkbook(Array(20).fill(empty)))
  expect(summary.data[20]).toEqual([20,0,0,0,0,0,0])
  expect(detail.data).toHaveLength(1)
  expect(()=>historyWorkbook([])).toThrow()
  expect(()=>historyWorkbook(Array(21).fill(empty))).toThrow()
  const many={total:0,counts:{...counts,해결:50001},items:Array(50001).fill(fixed)}
  expect(()=>historyWorkbook([many,many])).toThrow()
})

test('파일명·엑셀 행·속성·좌표·내부 번호를 제외하고 수식이나 외부 연결을 만들지 않는다',()=>{
  const item={...repeated,excelRow:321987,face:398412,label:'=2+2',coordinates:[432198,567899],name:'비공개.xlsx'}
  const parts=unzipSync(historyWorkbook([{total:2,counts:{...counts,지속:2},items:[item]}]))
  const xml=Object.values(parts).map(s=>strFromU8(s)).join('')
  expect(xml).not.toMatch(/321987|398412|=2\+2|432198|567899|비공개|<f\b|TargetMode="External"/)
  expect(xml).toContain('autoFilter ref="A1:H2"')
})

test('허용하지 않은 상태·식별값 또는 잘못된 집계는 저장을 중단한다',()=>{
  for(const value of [{state:'constructor'},{kind:'=2+2'},{sheet:'임의 자료'},{row:-1},{group:0},{count:1.5},{count:0}]){
    expect(()=>historyWorkbook([{total:2,counts:{...counts,지속:2},items:[{...repeated,...value} as HistoryItem]}])).toThrow()
  }
  expect(()=>historyWorkbook([{...empty,total:NaN}])).toThrow()
  expect(()=>historyWorkbook([{...empty,items:[fixed]}])).toThrow()
})

test('누락으로 직전 오류의 해결 여부를 확인할 수 없을 때 현재 오류 수에 중복 합산하지 않는다',async()=>{
  const {steps}=trackRevision([{sheet:'선택 필지',row:1,kind:'면적 다름'}],undefined,[
    {sheet:'선택 필지',row:1,kind:'엑셀 누락'}
  ])
  const [summary]=await readXlsxFile(historyWorkbook(steps))
  expect(summary.data[1]).toEqual([1,1,0,0,1,0,1])
})

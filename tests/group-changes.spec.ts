import {test,expect} from '@playwright/test'
import readXlsxFile from 'read-excel-file/universal-single-thread'
import {compareIssues,changeWorkbook} from '../src/features/review/groupChanges'
import type {GroupIssue} from '../src/features/review/groupCheck'

const item=(row:number,excelRow:number,kind='면적 다름'):GroupIssue=>({sheet:'선택 필지',kind,row,excelRow,group:1,face:row-1})

test('시트 순서와 무관하게 원본 행과 종류별로 해결·잔여·신규를 나누며 기준을 유지한다',async()=>{
  const before=[item(1,2),item(2,3),item(2,3,'비율 다름')]
  const after=[item(2,2),item(1,3,'그룹 다름')]
  const result=compareIssues(before,after)
  expect(result.counts).toMatchObject({해결:2,잔여:1,신규:1})
  expect(result.changes.find(i=>i.state==='잔여')).toMatchObject({row:2,face:1,beforeRow:3,excelRow:2})
  expect(result.changes.find(i=>i.state==='해결')).toMatchObject({row:1,face:0,beforeRow:2})
  expect(compareIssues(before,[]).counts.해결).toBe(3)
  expect(compareIssues([],after).counts.신규).toBe(2)
  expect(compareIssues([],[]).changes).toHaveLength(0)
  const [summary,details]=await readXlsxFile(changeWorkbook(result))
  expect(summary.sheet).toBe('전후 요약')
  expect(details.sheet).toBe('전후 오류')
  expect(details.data).toHaveLength(5)
  expect(details.data.find(r=>r[0]==='잔여')).toEqual(['잔여','면적 다름','선택 필지',3,2,2,1,'가능'])
})
test('번호가 잘못되거나 대조할 행이 사라진 경우 해결로 단정하지 않는다',()=>{
  const unknown:GroupIssue={sheet:'선택 필지',kind:'원본 행 번호 오류',excelRow:3}
  const missing:GroupIssue={sheet:'선택 필지',kind:'엑셀 누락',row:1,face:0}
  const result=compareIssues([unknown,item(1,2)],[unknown,missing])
  expect(result.counts).toEqual({잔여:0,신규:1,해결:0,'수정 전 확인':2,'수정 후 확인':1})
  expect(compareIssues([missing],[item(1,4)]).counts).toMatchObject({해결:1,'수정 후 확인':1})
})
test('그룹 번호, 시작과 끝 거리, 비교 시트가 다르면 서로 다른 오류로 분류한다',()=>{
  const group:GroupIssue={sheet:'그룹 비교',kind:'그룹 합계 다름',group:1,excelRow:2}
  const start:GroupIssue={sheet:'선택 기준',kind:'시작 거리 다름',excelRow:4}
  expect(compareIssues([group,start],[{...group,group:2},{...start,kind:'끝 거리 다름'}]).counts)
    .toMatchObject({해결:2,신규:2,잔여:0})
  expect(compareIssues([group,start],[{...group,excelRow:3},{...start,excelRow:5}]).counts.잔여).toBe(2)
})
test('그룹과 선택 기준 항목이 사라져 확인할 수 없는 합계는 해결 건수에서 제외한다',()=>{
  const sum:GroupIssue={sheet:'그룹 비교',kind:'그룹 합계 다름',group:2,excelRow:4}
  const end:GroupIssue={sheet:'선택 기준',kind:'끝 거리 다름',excelRow:5}
  const gone:GroupIssue[]=[{sheet:'그룹 비교',kind:'그룹 누락',group:2},{sheet:'선택 기준',kind:'선택 기준 누락 · 끝(m)'}]
  expect(compareIssues([sum,end],gone).counts).toMatchObject({해결:0,'수정 전 확인':2,신규:2})
  expect(compareIssues(gone,[sum,end]).counts).toMatchObject({신규:0,'수정 후 확인':2,해결:2})
})
test('잘못된 그룹을 범위 밖 번호로 바꾸면 그룹 일치를 확인할 수 없다',()=>{
  const wrong=item(2,3,'그룹 다름'),invalid=item(2,4,'그룹 번호 오류')
  expect(compareIssues([wrong],[invalid]).counts).toMatchObject({해결:0,'수정 전 확인':1,신규:1})
  expect(compareIssues([invalid],[wrong]).counts).toMatchObject({신규:0,'수정 후 확인':1,해결:1})
  expect(compareIssues([item(2,3)],[invalid]).counts.해결).toBe(1)
})
test('같은 행의 중복 2만 건도 한 건씩만 짝지으며 긴 행 번호는 검토표에서 보존한다',async()=>{
  const before=Array.from({length:20000},(_,i)=>item(1,i+2,'엑셀 중복'))
  const result=compareIssues(before,before.slice(1))
  expect(result.changes).toHaveLength(20000)
  expect(result.counts).toMatchObject({잔여:19999,해결:1,신규:0})
  const [,sheet]=await readXlsxFile(changeWorkbook(compareIssues([item(1234567890123456,5)],[])))
  expect(sheet.data[1][5]).toBe('1234567890123456')
})

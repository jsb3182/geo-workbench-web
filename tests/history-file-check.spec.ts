import {test,expect} from '@playwright/test'
import {checkHistory,chooseFiles} from '../src/features/review/historyFileCheck'
import type {ChangeSlice} from '../src/features/review/parcelHistory'
import type {HistoryItem} from '../src/features/review/revisionHistory'

const round=2,state='지속',big=Number.MAX_SAFE_INTEGER
const area:HistoryItem={sheet:'선택 필지',kind:'면적 다름',row:big,group:2,face:0,state,count:2}
const missed:HistoryItem={sheet:'선택 필지',kind:'공간자료 누락',row:99,group:1,state,count:1}
const noRow:HistoryItem={sheet:'그룹 비교',kind:'그룹 합계 다름',group:2,state,count:3}
function changes(...items:HistoryItem[][]):ChangeSlice{
  return {round,state,tracks:items.map(events=>({
    row:events[0].row,face:events[0].face,events:events.map(item=>({round,item}))
  }))}
}
const current=changes([area,{...area,kind:'비율 다름',count:1}],[missed],[noRow])
const parcel={round,state,row:big,group:2,count:3,area:8}
const first={round,state,row:99,title:'원본 99행',count:1}
const group={round,state,title:'그룹 비교 / 2번 그룹 / 그룹 합계 다름',count:3}
const book={summary:[group,first],details:[{round,...missed},{round,...noRow}]}

test('원본 번호가 길거나 없는 항목과 한 도형의 반복 오류를 구분하고 순서를 무시한다',()=>{
  const report=checkHistory(current,{parcels:[parcel],book})
  expect(report.differences).toEqual([])
  expect(report.sections.map(s=>[s.expected,s.actual,s.expectedCount,s.actualCount])).toEqual([[1,1,3,3],[2,2,4,4],[2,2,4,4]])
  expect(checkHistory(changes([missed],[noRow]),{book}).differences).toEqual([])
  expect(checkHistory(changes([area]),{parcels:[{...parcel,count:2}]}).differences).toEqual([])
})

test('총합이 같아도 누락·중복·건수 변경을 원본 항목별로 검출한다',()=>{
  const other={...area,row:3,face:1}
  const report=checkHistory(changes([area],[other],[missed],[noRow]),{
    parcels:[{...parcel,count:2},{...parcel,count:2}],
    book:{...book,summary:[{...first,count:0},{...group,count:4}]}
  })
  expect(report.differences.map(d=>d.reason).sort()).toEqual(['누락','중복','건수 불일치','건수 불일치'].sort())
  expect(report.differences.find(d=>d.reason==='누락')?.title).toBe('원본 3행')
  expect(report.differences.find(d=>d.reason==='건수 불일치')).toMatchObject({expected:1,actual:0})
})

test('다른 회차·변화 유형과 목록 외 필지, 그룹 번호와 제목 변경을 구분한다',()=>{
  for(const edit of [{round:1},{state:'신규'}]){
    const report=checkHistory(current,{parcels:[{...parcel,...edit}],book})
    expect(report.differences.map(d=>d.reason)).toEqual(['회차·유형 불일치'])
    expect(report.differences[0].fileScope).toBe((edit.round??round)+'차 '+(edit.state??state))
  }
  const result=checkHistory(current,{parcels:[{...parcel,group:3},{...parcel,row:52}],
    book:{...book,summary:[group,{...first,title:'표시 금지'}]}})
  expect(result.differences.map(d=>d.reason)).toEqual(['항목 불일치','목록 외','항목 불일치'])
  expect(JSON.stringify(result)).not.toContain('표시 금지')
})

test('엑셀 상세는 요약과 별도로 검사하고 한 항목에 속한 서로 다른 오류는 중복이 아니다',()=>{
  const second={...missed,kind:'엑셀 중복',count:3}
  const data={summary:[{...first,count:4}],details:[{round,...second},{round,...missed}]}
  const change=changes([missed,second])
  expect(checkHistory(change,{book:data}).differences).toEqual([])
  data.details[0]={round,...missed}
  const result=checkHistory(change,{book:data})
  expect(result.differences.map(d=>d.reason)).toEqual(['중복','누락'])
  expect(result.differences.every(d=>d.source==='오류 상세')).toBe(true)
})

test('빠진 파일과 빈 파일을 구별하고 원본보다 큰 안전 정수 합계를 거부한다',()=>{
  expect(checkHistory(current,{book}).sections[0].notice).toBe('파일 누락')
  expect(checkHistory(current,{book,parcels:[]}).differences.map(d=>d.reason)).toEqual(['누락'])
  expect(checkHistory(changes([missed]),{parcels:[],book}).sections[0].notice).toBe('대상 외 파일')
  expect(()=>checkHistory(current,{parcels:[{...parcel,count:big},parcel],book})).toThrow()
})

test('같은 필지의 중복 건수 오류는 파일 순서를 바꿔도 똑같이 찾는다',()=>{
  for(const counts of [[2,4],[4,2]]){
    const parcels=counts.map(count=>({...parcel,count}))
    const report=checkHistory(changes([area]),{parcels})
    expect(report.sections[0].counts).toEqual({'건수 불일치':1,중복:1})
    expect(report.differences.find(d=>d.reason==='건수 불일치')).toMatchObject({expected:2,actual:4})
  }
})

test('파일 선택은 확장자별 한 개와 각 20MB까지만 허용한다',()=>{
  const pkg={name:'결과.GPKG',size:20*1024*1024} as File
  const xls={name:'검수.xlsx',size:1} as File
  expect(chooseFiles([xls,pkg])).toEqual({gpkg:pkg,xlsx:xls})
  for(const files of [[],[pkg,pkg],[pkg,xls,xls],[xls,xls],[{name:'x.xlsm',size:8}],[{...pkg,size:pkg.size+1}],[{...xls,size:0}]])
    expect(()=>chooseFiles(files as File[])).toThrow()
})

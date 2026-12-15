import {expect,test} from '@playwright/test'
import type {GroupIssue} from '../src/features/review/groupCheck'
import {trackRevision,type RevisionHistory} from '../src/features/review/revisionHistory'

const area=(row:number):GroupIssue=>({sheet:'선택 필지',kind:'면적 다름',row,face:row-1,group:1})
const sum:GroupIssue={sheet:'그룹 비교',kind:'그룹 합계 다름',group:1}
const end:GroupIssue={sheet:'선택 기준',kind:'끝 거리 다름'}

test('최초 대조 뒤에는 직전 회차와 비교하고 해결됐다가 돌아온 오류만 재발로 센다',()=>{
  const base=[area(1),sum,end]
  const first=trackRevision(base,undefined,[area(1),{...sum,group:2}])
  const next=trackRevision(base,structuredClone(first),base)
  expect(first.steps).toHaveLength(1)
  expect(first.steps[0]).toMatchObject({total:2,counts:{지속:1,재발:0,신규:1,해결:2,'확인 필요':0}})
  expect(next.steps[1]).toMatchObject({total:3,counts:{지속:1,재발:2,신규:0,해결:1,'확인 필요':0}})
  expect(next.steps[1].items).toContainEqual(expect.objectContaining({sheet:'선택 기준',state:'재발'}))
  expect(next.steps[1].items).toContainEqual(expect.objectContaining({state:'지속',face:0}))
  expect(trackRevision(base,next,[]).steps[2].counts.해결).toBe(3)
})

test('기준과 같아도 1차를 기록하고 같은 오류의 재입력과 행 순서 변경은 누적하지 않는다',()=>{
  const first=trackRevision([],undefined,[])
  expect(first.steps).toHaveLength(1)
  const input=[{...area(1),excelRow:3,비공개:'원문'},sum,area(1)]
  const second=trackRevision([],first,input)
  const again=trackRevision([],second,[area(1),{...area(1),excelRow:9},sum])
  expect(again).toBe(second)
  expect(again.steps).toHaveLength(2)
  expect(again.steps[1].items).toHaveLength(2)
  expect(JSON.stringify(again.steps)).not.toMatch(/excelRow|원문/)
})

test('반복 오류는 개별 건수로 대조하고 2만 건도 한 유형으로 묶는다',()=>{
  const base=Array(2).fill(area(1))
  const first=trackRevision(base,undefined,[area(1)])
  const next=trackRevision(base,first,base)
  const many=trackRevision(base,next,Array(20000).fill(area(1)))
  expect(first.steps[0].counts).toMatchObject({지속:1,해결:1})
  expect(next.steps[1].counts).toMatchObject({지속:1,재발:1,신규:0})
  expect(many.steps[2].counts).toMatchObject({지속:2,재발:0,신규:19998})
  expect(many.steps[2].items).toHaveLength(2)
})

test('누락으로 판정할 수 없는 값과 잘못된 번호는 해결 또는 재발로 오인하지 않는다',()=>{
  const unknown:GroupIssue={sheet:'선택 필지',kind:'원본 행 번호 오류'}
  const base=[area(1),sum,end,unknown]
  const gap:GroupIssue[]=[
    {...area(1),kind:'엑셀 누락'},{...sum,kind:'그룹 누락'},
    {...end,kind:'선택 기준 누락 · 끝(m)'},unknown
  ]
  const first=trackRevision(base,undefined,gap)
  expect(first.steps[0].counts).toEqual({지속:0,재발:0,신규:3,해결:0,'확인 필요':5})
  expect(trackRevision(base,first,base).steps[1].counts).toEqual({지속:0,재발:0,신규:0,해결:3,'확인 필요':5})
})

test('이력 20회까지는 유지하고 같은 파일을 다시 열어도 한도를 넘지 않는다',()=>{
  let history:RevisionHistory|undefined
  for(let i=0;i<20;i++)history=trackRevision([],history,i%2?[area(1)]:[])
  expect(trackRevision([],history,[area(1)])).toBe(history)
  expect(()=>trackRevision([],history,[])).toThrow(RangeError)
  expect(history?.steps).toHaveLength(20)
})

test('누적 10만 항목 초과 시 기존 이력을 건드리지 않는다',()=>{
  const many=Array.from({length:20000},(_,i)=>area(i+1))
  let history:RevisionHistory|undefined
  for(let i=0;i<5;i++)history=trackRevision([],history,i%2?[]:many)
  expect(()=>trackRevision([],history,[])).toThrow(RangeError)
  expect(history?.steps).toHaveLength(5)
})

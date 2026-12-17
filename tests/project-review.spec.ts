import {expect,test} from '@playwright/test'
import {isReactive,ref} from 'vue'
import type {GroupIssue} from '../src/features/review/groupCheck'
import type {SavedGroups} from '../src/features/review/savedGroups'
import type {GroupSession} from '../src/features/review/useGroupReview'
import {compareIssues} from '../src/features/review/groupChanges'
import {createReview} from '../src/features/review/groupReview'
import {trackRevision} from '../src/features/review/revisionHistory'
import {parcelHistory} from '../src/features/review/parcelHistory'
import {emptySelection,selectMatches,undoSelection} from '../src/features/review/historySelection'
import {restoreReview,saveReview} from '../src/features/review/projectReview'

const saved:SavedGroups={
  from:0,to:100,count:1,area:90,overlap:60,
  groups:[{no:1,count:1,area:90,overlap:60,label:'보관 금지'}],
  records:[{row:3,no:1,source:90,overlap:60}]
}
const area:GroupIssue={sheet:'선택 필지',kind:'면적 다름',row:3,face:0,group:1,excelRow:2}
const missing:GroupIssue={sheet:'선택 필지',kind:'공간자료 누락',row:77,group:2,excelRow:3}
const invalid:GroupIssue={sheet:'선택 필지',kind:'원본 행 번호 오류',excelRow:4}
const base={count:1,issues:[area]}
const latest=[area,missing,invalid,{...invalid,excelRow:5}]

function session():GroupSession{
  const history=trackRevision(base.issues,trackRevision(base.issues,undefined,[]),latest)
  const result=compareIssues(base.issues,latest)
  const review=createReview(result)
  review.togglePage([result.changes[2]])
  review.setStatus('보류')
  review.selected.clear()
  review.togglePage([result.changes[3]])
  review.setStatus('검토 완료')
  const tracks=parcelHistory(history.steps)
  const selection=selectMatches(emptySelection(),[tracks[0],tracks[2]])
  return {base,history,result,review,parcels:{tracks,selection},notice:'보관 금지'}
}
const json=(value:GroupSession)=>JSON.parse(JSON.stringify(saveReview(value)))

test('기준, 전후 검토 표시와 체크, 이력 선택을 복원해 다음 수정본을 비교한다',()=>{
  const input=session(),data=json(input)
  expect(JSON.stringify(data)).not.toContain('보관 금지')
  const restored=restoreReview(data,saved)
  expect(isReactive(ref(restored).value)).toBe(false)
  expect(restored.base).toEqual(input.base)
  expect(restored.result).toEqual(input.result)
  expect(restored.history).toEqual(input.history)
  expect(restored.review!.rows()).toEqual(input.review!.rows())
  expect(restored.review!.rows()[0].excelRow).toBe(5)
  if(!restored.result||!('changes' in restored.result))throw Error()
  expect(restored.review!.status(restored.result.changes[2])).toBe('보류')
  const {tracks,selection}=restored.parcels!
  expect(selection.picked.has(tracks[0])).toBe(true)
  expect(selection.picked.has(tracks[2])).toBe(true)
  expect(undoSelection(selection).picked.size).toBe(0)
  expect(trackRevision(restored.base.issues,restored.history,[missing]))
    .toEqual(trackRevision(base.issues,input.history,[missing]))
  expect(json(restored)).toEqual(data)
})

test('기준 결과 보기와 오류 없는 수정본을 구분하고 20회 초과 비교는 기존 이력을 유지한다',()=>{
  const initial=restoreReview(json({base,result:base}),saved)
  expect(initial.result).toBe(initial.base)
  let history=trackRevision(base.issues,undefined,[])
  const result=compareIssues(base.issues,[])
  const checked=restoreReview(json({base,history,result,review:createReview(result)}),saved)
  expect(checked.result).toEqual(result)
  for(let i=1;i<20;i++)history=trackRevision(base.issues,history,i%2?[area]:[])
  const restored=restoreReview(json({base,history,result,review:createReview(result)}),saved)
  expect(restored.history?.steps.length).toBe(20)
  expect(restored.notice).toContain('20회')
  expect(restored.result).toEqual(result)
  expect(restoreReview(json({base,history}),saved).result).toBeUndefined()
})

test('기준·회차·현재 오류의 건수가 달라지거나 일부 이력이 누락되면 복원하지 않는다',()=>{
  const original=json(session())
  for(const modify of [
    (d:typeof original)=>d.base.pop(),
    (d:typeof original)=>d.rounds[0].push(d.rounds[1][0]),
    (d:typeof original)=>d.rounds.shift(),
    (d:typeof original)=>d.current.pop(),
    (d:typeof original)=>d.counts[0]=0,
    (d:typeof original)=>d.counts[1]=-1,
    (d:typeof original)=>d.counts[2]=9000,
    (d:typeof original)=>d.counts[3]=null
  ]){
    const data=structuredClone(original)
    modify(data)
    expect(()=>restoreReview(data,saved)).toThrow()
  }
})

test('누락된 원본·시트와 값이 없는 그룹을 복원하고 중복 오류는 건수로만 보관한다',()=>{
  const before:GroupIssue[]=[
    {sheet:'선택 필지',kind:'엑셀 누락',row:3,face:0,group:1},
    {sheet:'그룹 비교',kind:'그룹 누락',group:1},
    {sheet:'그룹 비교',kind:'선택 합계 누락'},
    {sheet:'선택 기준',kind:'선택 기준 누락 · 끝(m)'}
  ]
  const after:GroupIssue[]=[
    {sheet:'그룹 비교',kind:'그룹 합계 다름',group:2,excelRow:2},
    ...Array.from({length:20000},(_,i)=>({...invalid,excelRow:i+2}))
  ]
  const first=trackRevision(before,undefined,after)
  const history=trackRevision(before,first,[missing])
  const result=compareIssues(before,[missing])
  const data=json({base:{count:before.length,issues:before},history,result,review:createReview(result)})
  expect(data.rounds[0]).toHaveLength(2)
  expect(restoreReview(data,saved).history).toEqual(history)
})

test('외부 문구와 잘못된 행, 도형, 그룹, 누락된 회차, 선택 범위 초과를 거부한다',()=>{
  const original=json(session())
  for(const modify of [
    (d:typeof original)=>d.extra='파일명',
    (d:typeof original)=>d.base[0][1]='=비공개',
    (d:typeof original)=>d.base[0][2]=77,
    (d:typeof original)=>d.base[0][3]=1,
    (d:typeof original)=>d.base[0][4]=2,
    (d:typeof original)=>d.base[0][5]=20002,
    (d:typeof original)=>d.rounds.pop(),
    (d:typeof original)=>d.rounds.push(d.rounds[1]),
    (d:typeof original)=>d.rounds[1][0][5]=Number.MAX_SAFE_INTEGER,
    (d:typeof original)=>d.rounds=Array(21).fill([]),
    (d:typeof original)=>d.picked.push(99),
    (d:typeof original)=>d.batch.push(1),
    (d:typeof original)=>d.marks[0][1]='개인 메모',
    (d:typeof original)=>d.marks.push(d.marks[0])
  ]){
    const data=structuredClone(original)
    modify(data)
    expect(()=>restoreReview(data,saved)).toThrow()
  }
  expect(()=>saveReview({base:{count:1,issues:[{...area,kind:'저장 금지'}]}})).toThrow()
})

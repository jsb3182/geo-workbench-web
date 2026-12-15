import {expect,test} from '@playwright/test'
import type {GroupIssue} from '../src/features/review/groupCheck'
import {trackRevision,type HistoryItem,type Revision} from '../src/features/review/revisionHistory'
import {parcelHistory} from '../src/features/review/parcelHistory'

const area=(row:number,face?:number):GroupIssue=>({sheet:'선택 필지',kind:'면적 다름',row,face,group:1})
const counts=()=>({지속:0,재발:0,신규:0,해결:0,'확인 필요':0})

test('원본 행 순으로 묶고 같은 회차의 여러 오류와 재발·중복 건수를 보존한다',()=>{
  const a=area(2,0),b=area(10,1),ratio={...a,kind:'비율 다름'}
  const base=[b,a,a,a,ratio]
  const one=trackRevision(base,undefined,[a,ratio])
  const two=trackRevision(base,one,[ratio,b,a,a,a])
  const tracks=parcelHistory(two.steps)
  expect(tracks.map(t=>[t.row,t.face])).toEqual([[2,0],[10,1]])
  expect(tracks[0].counts).toEqual({...counts(),지속:4,해결:2,재발:2})
  expect(tracks[0].events.map(e=>e.round)).toEqual([1,1,1,2,2,2])
  expect(tracks[1].events.map(e=>[e.round,e.item.state])).toEqual([[1,'해결'],[2,'재발']])
  expect(tracks[0].events[0].item).toBe(one.steps[0].items.find(i=>i.row===2))
})

test('행 없는 오류는 시트·종류·그룹을 구분하고 도형 없는 행도 전체 회차 집계와 일치한다',()=>{
  const missing:GroupIssue={sheet:'선택 필지',row:99,group:1,kind:'공간자료 누락'}
  const group:GroupIssue={sheet:'그룹 비교',group:1,kind:'그룹 합계 다름'}
  const invalid:GroupIssue={sheet:'선택 필지',kind:'원본 행 번호 오류'}
  const criteria:GroupIssue={sheet:'선택 기준',kind:'시작 거리 다름'}
  const issues=[group,{...group,group:2},{...group,kind:'그룹 값 다름'},invalid,criteria,missing,area(2,0)]
  const one=trackRevision([],undefined,issues)
  const {steps}=trackRevision([],one,[criteria,invalid,missing])
  const tracks=parcelHistory(steps)
  expect(tracks.map(t=>t.row)).toEqual([2,99,undefined,undefined,undefined,undefined,undefined])
  expect(tracks.slice(1).every(t=>t.face===undefined)).toBe(true)
  expect(tracks.slice(2).every(t=>t.events.length===2)).toBe(true)
  const totals=steps.map(counts)
  for(const {events} of tracks)for(const {round,item} of events)totals[round-1][item.state]+=item.count
  expect(totals).toEqual(steps.map(s=>s.counts))
})

test('도형 번호가 누락되거나 서로 다르면 다시 같은 번호가 들어와도 연결하지 않는다',()=>{
  const base=[area(2,0),area(3,1),area(4)]
  const one=trackRevision([],undefined,base)
  const two=trackRevision([],one,[area(2,2),area(3),area(4,3),area(5,4)])
  const {steps}=trackRevision([],two,base)
  expect(parcelHistory(steps).map(t=>t.face)).toEqual([undefined,undefined,undefined,4])
})

test('빈 회차 뒤에도 회차 번호를 유지하며 누적 10만 항목을 원문 복제 없이 묶는다',()=>{
  const empty:Revision={total:0,items:[],counts:counts()}
  expect(parcelHistory([])).toEqual([])
  expect(parcelHistory([empty])).toEqual([])
  const steps=[empty]
  for(let n=0;n<5;n++){
    const items=Array.from({length:20000},(_,j):HistoryItem=>({...area(20000-j,j),state:'지속',count:1}))
    steps.push({total:20000,counts:{...counts(),지속:20000},items})
  }
  const tracks=parcelHistory(steps)
  expect(tracks).toHaveLength(20000)
  expect(tracks.reduce((n,t)=>n+t.counts.지속,0)).toBe(100000)
  expect(tracks[0].events.map(e=>e.round)).toEqual([2,3,4,5,6])
  expect(tracks[19999].events[4].item).toBe(steps[5].items[0])
})

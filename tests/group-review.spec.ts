import {test,expect} from '@playwright/test'
import {effect} from 'vue'
import {compareIssues} from '../src/features/review/groupChanges'
import {createReview} from '../src/features/review/groupReview'

const issue={sheet:'선택 필지' as const,kind:'면적 다름',excelRow:3,row:42,face:1}

test('같은 행·종류의 반복 오류를 개별 선택하고 필터 밖 표시를 유지하며 대조 순서로 저장한다',()=>{
  const result=compareIssues([issue,issue,{...issue,row:99}],[issue,issue,{...issue,excelRow:9,row:undefined}])
  const review=createReview(result)
  const [a,b,c,resolved]=result.changes
  expect(result.changes.map(i=>i.state)).toEqual(['잔여','잔여','수정 후 확인','해결'])
  const counts:number[]=[]
  const observer=effect(()=>{counts.push(review.selected.size)})
  review.togglePage([c,resolved])
  review.setStatus('보류')
  review.togglePage([b])
  expect(counts).toEqual([0,1,2])
  expect(review.selected.has(a)).toBe(false)
  expect(review.rows().map(i=>[i.state,i.review])).toEqual([['잔여','미검토'],['수정 후 확인','보류']])
  review.setStatus('검토 완료')
  review.togglePage([b,c])
  expect(review.rows()).toEqual([])
  expect(review.status(b)).toBe('검토 완료')
  review.togglePage([c,a])
  review.setStatus('미검토')
  expect(review.status(c)).toBe('미검토')
  expect(review.status(b)).toBe('검토 완료')
  expect(result.counts.해결).toBe(1)
  expect(result.changes.some(i=>'review' in i)).toBe(false)
  expect(structuredClone(review.rows())).toEqual(review.rows())
  expect(createReview(result).rows()).toHaveLength(0)
  observer.effect.stop()
})

test('선택한 면과 연결 오류를 구분하고 도형 없는 오류만 원래 순서와 검토 상태로 뽑는다',()=>{
  const parcel={...issue,face:0}
  const result=compareIssues([],[
    parcel,{...parcel,kind:'비율 다름'},
    {sheet:'그룹 비교',kind:'그룹 누락',group:1},
    {...issue,kind:'공간자료 누락',row:99,face:undefined},
    {...issue,row:45,face:1}
  ])
  const review=createReview(result)
  const [a,b,c,d,e]=result.changes
  review.togglePage([d,a])
  review.setStatus('보류')
  review.togglePage([c,b,e])
  expect(review.parcels()).toEqual({unique:2,linked:3,missing:2})
  expect(review.rows(true).map(i=>[i.kind,i.review])).toEqual([['그룹 누락','미검토'],['공간자료 누락','보류']])
  expect(review.rows()).toHaveLength(5)
  review.togglePage([a,b,e])
  expect(review.parcels()).toEqual({unique:0,linked:0,missing:2})
  review.selected.clear()
  expect(review.parcels()).toEqual({unique:0,linked:0,missing:0})
})

test('중복 오류 2만 건을 선택해도 공간자료의 첫 면을 한 필지로 센다',()=>{
  const result=compareIssues([],Array(20000).fill({...issue,face:0}))
  const review=createReview(result)
  review.togglePage(result.changes)
  expect(review.parcels()).toEqual({unique:1,linked:20000,missing:0})
  expect(review.rows(true)).toEqual([])
})

test('검토 대상이 아닌 해결 내역은 선택에 포함하지 않으며 부분 선택한 페이지를 모두 선택한다',()=>{
  const result=compareIssues([issue],[{...issue,row:4},{...issue,row:5}])
  const review=createReview(result)
  const [a,b,c]=result.changes
  review.togglePage([c])
  expect(review.selected.size).toBe(0)
  review.togglePage([a])
  review.togglePage([a,b,c])
  expect(review.rows()).toHaveLength(2)
  review.togglePage([a,b,c])
  expect(review.selected.size).toBe(0)
})

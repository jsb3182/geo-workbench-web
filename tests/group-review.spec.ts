import {test,expect} from '@playwright/test'
import {effect} from 'vue'
import {compareIssues} from '../src/groupChanges'
import {createReview} from '../src/groupReview'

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

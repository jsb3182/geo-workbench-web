import {expect,test} from '@playwright/test'
import {emptySelection,selectMatches,changePicked,undoSelection,countNew} from '../src/features/review/historySelection'
import type {ParcelTrack} from '../src/features/review/parcelHistory'
import {maxHistoryItems} from '../src/features/review/revisionHistory'

const track=(row?:number):ParcelTrack=>({row,events:[],counts:{지속:0,신규:1,해결:0,재발:0,'확인 필요':0}})

test('조회 결과를 합칠 때 행 없는 항목도 구분하고 마지막 일괄 추가만 취소한다',()=>{
  const a=track(3),b=track(),c=track(),d=track(9)
  const initial=changePicked(emptySelection(),[a],false)
  const first=selectMatches(initial,[a,b])
  expect([...initial.picked]).toEqual([a])
  expect(countNew(first,[a,b,c])).toBe(1)
  const second=selectMatches(first,[b,c,d])
  expect(second.picked.size).toBe(4)
  expect(second.batch.size).toBe(2)
  expect(selectMatches(second,[])).toBe(second)
  expect(selectMatches(second,[a,b])).toBe(second)
  const manual=changePicked(changePicked(second,[c,b],true),[c],false)
  const restored=undoSelection(manual)
  expect([...restored.picked]).toEqual([a,c])
  expect(restored.picked.has(b)).toBe(false)
  expect(restored.batch.size).toBe(0)
  expect(undoSelection(restored)).toBe(restored)
})

test('고유 항목 10만 개에서 기존 선택과 모든 페이지를 중복 없이 합친다',()=>{
  const items=Array.from({length:maxHistoryItems},(_,i)=>track(i+1))
  const prior=changePicked(emptySelection(),[items[0],items.at(-1)!],false)
  expect(countNew(prior,items)).toBe(99998)
  const all=selectMatches(prior,items)
  expect(all.picked.size).toBe(100000)
  expect(all.batch.size).toBe(99998)
  expect(countNew(all,items)).toBe(0)
  const restored=undoSelection(all)
  expect([...restored.picked]).toEqual([items[0],items.at(-1)!])
})

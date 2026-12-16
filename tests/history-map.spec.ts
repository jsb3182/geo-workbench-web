import {expect,test} from '@playwright/test'
import {historyTargets,connectedFace,highlightSheet} from '../src/features/review/historyMap'
import {makeSheet,visibleRows} from '../src/features/snap/snapLayers'
import type {SavedGroups} from '../src/features/review/savedGroups'

const records=[18,3,11].map((row,i)=>({no:i===1?2:1,row,source:8,overlap:4}))
const source=records.map(({row},face)=>({face,values:{row_b:row}}))
const resolve=(track:{row?:number,face?:number})=>connectedFace(source,records,track)
const rows=source.map(({face})=>({type:'Feature' as const,geometry:{type:'Point' as const,coordinates:[face,0]},properties:{},id:face}))

test('모든 페이지의 유효한 도형만 한 번씩 모으고 이동 불가 항목 수와 오류 건수를 구분한다',()=>{
  const entries=[
    {track:{row:3,face:1},count:5},{track:{row:18,face:0},count:2},
    {track:{row:3,face:1},count:1},{track:{row:13},count:4},
    {track:{},count:3},{track:{row:11,face:2},count:1}
  ]
  expect(historyTargets(entries,resolve)).toEqual({faces:[1,0,2],missing:2,missingCount:7})
  expect(historyTargets([],resolve)).toEqual({faces:[],missing:0,missingCount:0})
})

test('도형과 속성표 또는 이력의 원본 행이 다르면 이동 대상으로 사용하지 않는다',()=>{
  for(const face of [undefined,-1,1.5,3,NaN,Infinity])expect(resolve({face,row:18})).toBeUndefined()
  expect(resolve({face:1,row:18})).toBeUndefined()
  expect(resolve({face:0})).toBeUndefined()
  for(const [face,row_b] of [[1,18],[0,3]]){
    expect(connectedFace([{face,values:{row_b}}],records,{face:0,row:18})).toBeUndefined()
  }
  expect(connectedFace(undefined,records,{face:0,row:18})).toBeUndefined()
})

test('강조할 때만 숨긴 도형을 표시하고 다른 그룹과 레이어 표시 설정은 보존한다',()=>{
  const sheet=makeSheet(0,rows,[])
  sheet.saved={hidden:[1],stats:{records} as SavedGroups}
  const shown=highlightSheet(sheet,[0])
  expect(shown.rows.map(row=>row.id)).toEqual([0,1])
  expect(shown.selected).toEqual([0])
  expect(visibleRows(sheet).map(row=>row.id)).toEqual([1])
  sheet.shown=false
  sheet.transparency=100
  const hidden=highlightSheet(sheet,[2,0])
  expect(hidden.shown).toBe(true)
  expect(hidden.transparency).toBeLessThan(100)
  expect(hidden.rows.map(row=>row.id)).toEqual([0,2])
  expect([sheet.shown,sheet.transparency,sheet.saved.hidden]).toEqual([false,100,[1]])
  expect(sheet.selected).toBeUndefined()
})

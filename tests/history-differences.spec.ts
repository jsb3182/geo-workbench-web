import {test,expect} from '@playwright/test'
import readXlsxFile from 'read-excel-file/universal-single-thread'
import {strFromU8,unzipSync} from 'fflate'
import {checkHistory} from '../src/features/review/historyFileCheck'
import {reviewDifferences} from '../src/features/review/historyDifferences'
import {connectedFace} from '../src/features/review/historyMap'
import type {ChangeSlice} from '../src/features/review/parcelHistory'

const round=2,state='신규'
const big=Number.MAX_SAFE_INTEGER
const source=[big,3,11,7,2,6,4]
const change:ChangeSlice={round,state,tracks:source.map((row,face)=>({
  row,face,events:[{round,item:{sheet:'선택 필지',kind:'면적 다름',row,face,group:1,state,count:1}}]
}))}
const parcels=source.map(row=>({row,group:1,round,state,count:0}))
const records=source.map(row=>({row,no:1,source:8,overlap:4}))
const rows=source.map((row,face)=>({face,values:{row_b:row}}))

test('원본의 첫 도형도 누락 필지로 이동하고 파일의 순번이나 목록 밖 행을 도형으로 쓰지 않는다',()=>{
  const {differences}=checkHistory(change,{parcels:[...parcels.slice(1).reverse(),{...parcels[0],row:99}]})
  const missing=differences.find(d=>d.reason==='누락')!
  expect(missing).toMatchObject({row:big,face:0,expected:1})
  expect(connectedFace(rows,records,missing)).toBe(0)
  expect(connectedFace(rows.slice().reverse(),records,missing)).toBeUndefined()
  const extra=differences.find(d=>d.reason==='목록 외')!
  expect(extra).toMatchObject({row:99,position:7,actual:0})
  expect(connectedFace(rows,records,extra)).toBeUndefined()
  expect(differences[0]).toMatchObject({row:4,face:6,position:1})
})

test('페이지 분할 전에 사유를 필터링하고 엑셀에 모든 페이지와 0건·긴 번호를 보존한다',async()=>{
  const report=checkHistory(change,{parcels:[{...parcels[0],round:1},...parcels.slice(1)]})
  const review=reviewDifferences(report,round,state)
  const first=review.page('',0)
  expect(first.total).toBe(8)
  expect(first.visible).toHaveLength(5)
  const end=review.page('건수 불일치',1)
  expect(end.matches).toBe(7)
  expect(end.pages).toBe(2)
  expect(end.visible.map(d=>d.row)).toEqual([6,4])
  const bytes=review.excel()
  const [sheet]=await readXlsxFile(bytes)
  expect(sheet.sheet).toBe('검수 차이')
  expect(sheet.data[0]).toEqual(['회차','변화','자료','사유','항목','원본 행','파일 순번','화면 건수','파일 건수','파일 회차·유형'])
  expect(sheet.data.slice(1).map(line=>line[5])).toEqual([String(big),...source.slice(1)])
  expect(sheet.data[1].slice(6,9)).toEqual([1,1,0])
  expect(sheet.data.slice(1).every(line=>line[3]==='건수 불일치')).toBe(true)
  review.page('회차·유형 불일치',0)
  expect((await readXlsxFile(review.excel()))[0].data[1][9]).toBe('1차 신규')
  expect(strFromU8(unzipSync(bytes)['xl/worksheets/sheet1.xml'])).not.toMatch(/<f\b|geom|face|좌표/)
})

test('0개인 필터와 파일 누락 안내를 원래 판정과 분리하고 빈 결과를 저장하지 않는다',async()=>{
  const review=reviewDifferences(checkHistory(change,{}),round,state)
  const none=review.page('목록 외',0)
  expect(none.sections[0].notice).toBe('파일 누락')
  expect(none.matches).toBe(0)
  expect(none.total).toBe(7)
  expect(()=>review.excel()).toThrow()
  expect(()=>review.page('알 수 없음' as never,0)).toThrow()
  expect(()=>review.page('',-1)).toThrow()
  const missing=review.page('누락',0)
  expect(missing.matches).toBe(7)
  const [sheet]=await readXlsxFile(review.excel())
  expect(sheet.data[1].slice(6,9)).toEqual([null,1,null])
  const exact=reviewDifferences(checkHistory(change,{parcels:parcels.map(p=>({...p,count:1}))}),round,state)
  expect(()=>exact.excel()).toThrow()
})

test('엑셀 자료의 원본 번호가 지도 필지와 같아도 연결하지 않고 임의 셀을 차이표에 옮기지 않는다',async()=>{
  const book={summary:[{round,state,title:'외부원문제외',row:big,count:1}],details:[]}
  const review=reviewDifferences(checkHistory(change,{book}),round,state)
  const extra=review.page('목록 외',0).visible[0]
  expect(extra.row).toBe(big)
  expect(connectedFace(rows,records,extra)).toBeUndefined()
  const xml=strFromU8(unzipSync(review.excel())['xl/worksheets/sheet1.xml'])
  expect(xml).not.toContain('외부원문제외')
  expect(xml).toContain('도형 없음')
})

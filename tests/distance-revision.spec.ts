import {expect,test} from '@playwright/test'
import type {CrossReport} from '../src/features/map/distanceCross'
import {compareRevisions} from '../src/features/map/distanceRevision'

type Row=CrossReport['rows'][number]
function row(number:number,status:Row['status'],...reasons:string[]):Row{
  return {number,name:'장소 '+number,address:'가람로 '+number,status,reasons,
    previousLine:number+1,currentLine:9-number,lines:status==='누락'?[]:[number+1],
    before:'100 m',after:'110 m',kind:'증가',delta:10}
}
function report(rows:Row[],issues:string[]=[]):CrossReport{
  return {start:'가람역',filter:'증가',total:7,expected:5,actual:rows.flatMap(r=>r.lines).length,
    coordinateFiles:0,rows,issues}
}

test('지도 번호로 해소·남음·신규를 판정하고 필터 밖 행의 삭제와 추가를 구분한다',()=>{
  const first=report([row(6,'일치'),row(2,'대상 외'),row(5,'일치'),row(4,'누락'),
    row(3,'불일치','목적지 정보'),row(1,'누락')],['3행 · 목적지 정보 오류'])
  const current=report([row(1,'일치'),row(6,'누락'),row(3,'일치'),row(5,'일치'),row(7,'대상 외'),
    row(4,'불일치','이전 거리·도로 결과','유형·증감')],['다른 오류'])
  const result=compareRevisions(first,current)
  expect(result.rows.map(r=>[r.number,r.state])).toEqual([
    [1,'해소'],[2,'해소'],[3,'해소'],[4,'남음'],[6,'신규'],[7,'신규']
  ])
  expect(result.rows[1].after).toContain('삭제')
  expect(result.rows[2]).toMatchObject({name:'장소 3',before:'불일치 · 목적지 정보',after:'일치'})
  expect(result.rows[3]).toMatchObject({before:'누락',after:'불일치 · 이전 거리·도로 결과 · 유형·증감'})
  expect(result.rows[5].before).toContain('없음')
  expect(result.previousIssues).toEqual(first.issues)
})

test('행을 옮기거나 중복 사유가 달라져도 같은 장소의 오류는 한 건으로 남으며 입력을 바꾸지 않는다',()=>{
  const first=report([{...row(4,'불일치','지도 번호 중복'),lines:[7,4]},row(2,'대상 외')])
  const current=report([{...row(2,'대상 외'),lines:[8]},{...row(4,'불일치','목적지 정보'),lines:[2]}])
  const original=structuredClone([first,current])
  const result=compareRevisions(first,current)
  expect(result.rows.map(r=>[r.number,r.state])).toEqual([[2,'남음'],[4,'남음']])
  expect(result.rows[1]).toMatchObject({before:'불일치 · 지도 번호 중복',after:'불일치 · 목적지 정보'})
  expect([first,current]).toEqual(original)
})

test('원본 연결이 없는 잘못된 번호와 출발지는 엑셀 행별로 분리하고 자체 오류도 보존한다',()=>{
  const invalid=(number:number,line:number)=>({...row(number,'대상 외','지도 번호 확인'),
    previousLine:undefined,currentLine:undefined,lines:[line]})
  // 좌표를 뺀 파일에도 출발지 번호가 입력될 수 있다.
  const first=report([invalid(0,8),invalid(8,2),invalid(0,4),row(3,'일치')],['건수 불일치'])
  const current=report([invalid(8,5),invalid(0,2),row(3,'일치')])
  expect(compareRevisions(first,current)).toEqual({
    rows:[],moved:[],unmatchedBefore:[2,4,8],unmatchedAfter:[2,5],previousIssues:['건수 불일치']
  })
})

test('두 변화표의 필터가 다르면 같은 기준으로 다시 저장하도록 안내한다',()=>{
  const first=report([])
  expect(()=>compareRevisions(first,{...first,filter:'전체'})).toThrow('같은 필터')
})

test('좌표 검증 범위가 달라지면 기존의 위치 오류를 해소로 간주하지 않는다',()=>{
  const first={...report([row(1,'불일치','목적지 정보')]),coordinateFiles:2}
  expect(()=>compareRevisions(first,report([row(1,'일치')]))).toThrow('좌표 포함')
})

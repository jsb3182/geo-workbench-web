import {test,expect} from '@playwright/test'
import {compareRoad,roadDifference} from '../src/features/map/roadDifference'

const path=(meters:number)=>({meters,startGap:0,endGap:30,line:[]})
const absent={error:'두 지점 사이에 연결된 자동차 경로가 없습니다.'}
// 출발지가 2번이고 저장 시트의 정렬 순서는 지도 번호와 다르다.
const rows=[
  {number:3,status:'연결',road:3800.2},
  {number:1,status:'연결',road:3200},
  {number:4,status:'경로가 없습니다'}
]

test('지도 번호로 저장값을 찾고 이번 도로 거리에서 저장 거리를 뺀다',()=>{
  expect(roadDifference(rows,1,path(3800))).toEqual({saved:'저장 3,200 m',change:'+600 m',kind:'증가',delta:600})
  expect(roadDifference(rows,3,path(3800.1))).toEqual({saved:'저장 3,800.2 m',change:'−0.1 m',kind:'감소',delta:-0.1})
  expect(roadDifference(rows,3,path(3800.2))?.change).toBe('동일')
  expect(roadDifference(rows,3,path(3800.3))?.change).toBe('+0.1 m')
  expect(roadDifference(rows,2,path(600))).toBeUndefined()
  expect(roadDifference(undefined,1,path(600))).toBeUndefined()
})

test('한쪽이라도 미연결이면 0m를 대신 넣지 않고 연결 상태를 비교한다',()=>{
  expect(roadDifference(rows,1,absent)).toEqual({saved:'저장 3,200 m',change:'연결 → 미연결',kind:'연결 → 미연결'})
  expect(roadDifference(rows,4,path(300))).toEqual({saved:'저장 미연결',change:'미연결 → 연결',kind:'미연결 → 연결'})
  expect(roadDifference(rows,4,absent)?.change).toBe('미연결 유지')
})

test('재계산 중과 중단·실패를 구별하고 저장 당시 미계산도 증감에서 제외한다',()=>{
  expect(roadDifference(rows,1,undefined,true)?.change).toBe('비교 대기')
  expect(roadDifference(rows,1,undefined)).toEqual({saved:'저장 3,200 m',change:'미비교',kind:'미비교'})
  expect(roadDifference(rows,4,undefined)?.change).toBe('미비교')
  for(const status of ['중단','계산 불가']){
    const saved=[{number:1,status}]
    expect(roadDifference(saved,1,path(20))).toEqual({saved:'저장 '+status,change:'미비교',kind:'미비교'})
    expect(roadDifference(saved,1,absent)?.change).toBe('미비교')
  }
})

test('화면과 변화표는 같은 분류를 쓰고 음의 영이나 계산 불가를 거리로 다루지 않는다',()=>{
  expect(compareRoad(rows[1],3199.96,false)).toEqual({kind:'동일',delta:0})
  const rounded=[{number:1,status:'연결',road:100.05}]
  expect(roadDifference(rounded,1,path(100))).toEqual({saved:'저장 100.1 m',change:'−0.1 m',kind:'감소',delta:-0.1})
  expect(roadDifference(rounded,1,path(100.14))?.kind).toBe('동일')
  expect(compareRoad(rows[1],3200.1,false)).toEqual({kind:'증가',delta:.1})
  expect(compareRoad(rows[1],3100,false)).toEqual({kind:'감소',delta:-100})
  expect(compareRoad(rows[1],undefined,true)).toEqual({kind:'미비교'})
  expect(compareRoad({status:'중단'},20,false)).toEqual({kind:'미비교'})
  expect(compareRoad({status:'계산 불가'},undefined,false)).toEqual({kind:'미비교'})
  expect(compareRoad(rows[2],undefined,false)).toEqual({kind:'미연결 유지'})
  expect(compareRoad(rows[2],1,false)).toEqual({kind:'미연결 → 연결'})
  expect(compareRoad(rows[1],undefined,false)).toEqual({kind:'연결 → 미연결'})
  expect(roadDifference(rows,1,undefined,true)).toHaveProperty('kind',undefined)
})

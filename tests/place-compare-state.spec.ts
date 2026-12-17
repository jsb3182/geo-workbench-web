import {expect,test} from '@playwright/test'
import type {PlaceResult} from '../src/api/vworld'
import {compareLimit,usePlaceCompare} from '../src/features/map/placeCompare'

function place(address:string,lon=127,lat=37):PlaceResult{
  return Object.freeze({address,lon,lat,x:0,y:0,source:'예제',road:'예시로',parcel:undefined})
}

const first=place('가온 ABC역')
const repeated={...first,address:' 가 온a bC 역 ',road:'다른 쪽의 주소 표기'}
const nearby=place('가온 ABC역',127.01)
const shared=place('다른 장소')

test('다른 페이지의 같은 지점을 중복으로 담지 않고 첫 후보 원본을 사용한다',()=>{
  const list=usePlaceCompare()
  expect(list.indexOf(first)).toBe(-1)
  list.add(first)
  list.add(first)
  list.add(repeated)
  expect(list.indexOf(repeated)).toBe(0)
  expect(list.rows.value).toHaveLength(1)
  expect(list.rows.value[0]).toBe(first)
  list.assign('start',repeated)
  expect(list.start.value).toBe(first)
  list.add(nearby)
  list.add(shared)
  list.add(place(first.address,127,37.01))
  expect(list.rows.value).toHaveLength(4)
  expect(list.indexOf(shared)).toBe(2)
  expect(list.indexOf(nearby)).toBe(1)
})

test('목록 밖 장소와 같은 좌표는 양방향 모두 거부하고 선택한 두 지점은 맞바꾼다',()=>{
  const list=usePlaceCompare()
  for(const row of [first,shared,nearby])list.add(row)
  list.assign('start',first)
  list.assign('end',shared)
  list.swap()
  expect(list.start.value).toBe(first)
  expect(list.end.value).toBeUndefined()
  expect(list.pair.value).toBeUndefined()
  list.assign('end',nearby)
  expect(list.pair.value).toEqual([first,nearby])
  list.assign('start',nearby)
  list.assign('end',shared)
  list.assign('end',place('목록 밖',128))
  expect(list.pair.value).toEqual([first,nearby])
  list.swap()
  list.assign('start',shared)
  list.assign('end',nearby)
  expect(list.pair.value).toEqual([nearby,first])
  expect(list.rows.value).toEqual([first,shared,nearby])
  list.swap()
  expect(list.pair.value).toEqual([first,nearby])
})

test('동일한 장소를 다른 쪽에서 빼도 해당 역할만 비우며 비교창끼리 상태를 공유하지 않는다',()=>{
  const a=usePlaceCompare(),b=usePlaceCompare()
  for(const list of [a,b]){
    list.add(first)
    list.add(nearby)
    list.assign('start',first)
    list.assign('end',nearby)
  }
  a.remove(shared)
  expect(a.pair.value).toEqual([first,nearby])
  a.remove(repeated)
  expect(a.indexOf(first)).toBe(-1)
  expect(a.start.value).toBeUndefined()
  expect(a.end.value).toBe(nearby)
  expect(a.pair.value).toBeUndefined()
  a.remove(nearby)
  expect(a.end.value).toBeUndefined()
  expect(b.pair.value).toEqual([first,nearby])
  b.clear()
  expect(b.rows.value).toEqual([])
  expect(b.pair.value).toBeUndefined()
  expect(b.start.value).toBeUndefined()
  expect(b.end.value).toBeUndefined()
})

test('최대 10곳 이후 기존 항목을 밀어내지 않고 뺀 개수만큼 다시 담는다',()=>{
  const list=usePlaceCompare()
  expect(compareLimit).toBe(10)
  const rows=Array.from({length:11},(_,i)=>place('후보 '+i,127+i/100))
  rows.forEach(row=>list.add(row))
  expect(list.rows.value).toEqual(rows.slice(0,10))
  const before=list.rows.value
  list.remove(rows[0])
  list.add(rows[10])
  expect(before).toEqual(rows.slice(0,10))
  expect(list.rows.value).toEqual(rows.slice(1))
})

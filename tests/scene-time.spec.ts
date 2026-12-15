import {expect,test} from '@playwright/test'
import {clockText,koreaTime,readFlood,exampleFlood,connectedDepth,lightAt,summary,regionView} from '../src/features/scene/sceneTime'

test('한국 시각 자정·윤일, 조명과 전국 원경의 높이를 확인한다',()=>{
  expect(koreaTime('2024-02-29',0).toISOString()).toBe('2024-02-28T15:00:00.000Z')
  expect(()=>koreaTime('2025-02-29',60)).toThrow()
  expect(clockText(1470)).toBe('00:30')
  expect(lightAt(0).intensity).toBeLessThan(lightAt(720).intensity)
  expect(regionView('전국',390,700).zoom).toBeLessThan(regionView('전국',1280,800).zoom)
  expect(regionView('서울 남산',1280,800).zoom).toBeGreaterThan(14)
})
test('물길과 이어진 칸만 잠기고 수위가 낮아지면 다시 마른다',()=>{
  expect(connectedDepth([0,1,3,0,0,1,3,0],4,[0],2)).toEqual([2,1,0,0,2,1,0,0])
  expect(connectedDepth([0,1,3,0],4,[0],4)).toEqual([4,3,1,4])
  const water=exampleFlood(2)
  const peak=summary(water,12)
  expect(peak.wet).toBeGreaterThan(0)
  expect(peak.wet).toBeLessThan(summary(exampleFlood(3),12).wet)
  expect(summary(water,0).wet).toBe(0)
  expect(summary(water,24).wet).toBe(0)
})
const row=(depthsM:unknown=[0,.45,1.1])=>({type:'Feature',properties:{depthsM,name:'비공개',html:'<img>'},
  geometry:{type:'Polygon',coordinates:[[[127,38],[127.1,38],[127.1,38.1],[127,38]]]}})
const file=(r:unknown=row())=>({type:'FeatureCollection',start:'2026-07-27T23:40+09:00',stepMinutes:20,features:[r]})
test('침수심 파일은 한국 시각과 모든 단계의 유한 수치를 검사하고 다른 속성은 버린다',()=>{
  const data=readFlood(file())
  expect(data.times[2]).toBe('07-28 00:20')
  expect(summary(data,1)).toMatchObject({max:.45,wet:1})
  expect(JSON.stringify(data)).not.toContain('비공개')
  for(const v of [null,[],file(row([1,-1])),file(row([null,1])),file(row([0,1e9])),file(row([0])),
    {...file(),stepMinutes:0},{...file(),features:[row(),row([1,2])]}, {...file(),start:'2026-02-30T23:40+09:00'},
    {...file(),features:[...Array(3000)].fill(row())},file({...row(),geometry:{type:'Point',coordinates:[0,1]}}),
    file({...row(),geometry:{type:'Polygon',coordinates:[[[1,2],[3,4],[4,4],[1,2]]]}})])expect(()=>readFlood(v)).toThrow()
})

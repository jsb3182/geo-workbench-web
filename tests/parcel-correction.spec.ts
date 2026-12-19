import {test,expect} from '@playwright/test'
import {parseParcels} from '../src/features/parcels/parcels'
import {createSearch,orderedRows,collectParcels,batchReader,requestIds} from '../src/features/parcels/parcelSearch'
import {correctSearch,reviewCorrections} from '../src/features/parcels/parcelCorrection'
import type {Feature} from 'geojson'

const parse=(lots:string)=>parseParcels('9900010100',lots)
const ids=parse('4-1~5')
const boundary=(pnu:string):Feature=>({type:'Feature',properties:{pnu},geometry:{type:'Polygon',
  coordinates:[[[127,38],[127.01,38],[127.01,38.01],[127,38]]]}})

async function interrupted(){
  const job=createSearch(ids)
  await collectParcels(job,async id=>{
    if(id===ids[3])throw Error('시험 중단')
    return id===ids[1]?boundary(id):null
  })
  return job
}

test('경계 없음과 미완료를 함께 수정해도 서버에는 달라진 번호만 입력 순서로 보낸다',async()=>{
  const job=await interrupted()
  job.drafts.set(ids[4],'산 17 - 2')
  job.drafts.set(ids[2],'004-03')
  job.drafts.set(ids[0],'12번지')
  const changes=parse('12,산17-2')
  expect([...reviewCorrections(job).changes.values()]).toEqual(changes)
  const next=correctSearch(job)
  expect(next.ids).toEqual(parse('12,4-2,4-3,4-4,산17-2'))
  expect(next.results.get(ids[1])).toBe(job.results.get(ids[1]))
  expect(next.results.get(ids[2])).toBeNull()
  expect(next.missing).toBe(1)
  expect(next.results.has(ids[0])).toBe(false)
  const calls:string[][]=[]
  const targets=requestIds(next,true)
  await collectParcels(next,batchReader(async list=>{
    calls.push(list)
    return list.map(boundary).reverse()
  },targets),false,targets)
  expect(calls).toEqual([changes])
  expect(orderedRows(next).map(f=>f.properties!.pnu)).toEqual(parse('12,4-2,산17-2'))
  expect(requestIds(next,true)).toEqual([])
  expect(requestIds(next)).toEqual([ids[3]])
  await collectParcels(next,async id=>boundary(id))
  expect(requestIds(next)).toEqual([ids[2]])
  expect(job.ids).toEqual(ids)
  expect(job.missing).toBe(2)
})

test('잘못된 입력이나 중복이 하나라도 있으면 기존 경계와 입력 전체를 보존한다',async()=>{
  const job=await interrupted()
  job.drafts.set(ids[4],'산18')
  for(const value of ['-3','0','4-0','12345','산만','4~4','3,3','3;5','산3번지 6','다른동 8',
    '9900020200100040007','<img src=x>','5\n6','4-2','4-4','004-03','산0018']){
    job.drafts.set(ids[0],value)
    expect(()=>correctSearch(job),value).toThrow()
    expect(job.results.size).toBe(3)
    expect(job.ids).toEqual(ids)
  }
  job.drafts.clear()
  for(const key of [ids[1],parse('8')[0]]){
    job.drafts.set(key,'9')
    expect(()=>correctSearch(job)).toThrow()
    job.drafts.clear()
  }
  job.drafts.set(ids[0],'004-01')
  expect(()=>correctSearch(job)).toThrow()
  job.drafts.set(ids[0],'8')
  job.controller=new AbortController()
  expect(()=>correctSearch(job)).toThrow()
})

test('1,000건 중 바꾼 산지번만 다시 보내고 응답 오류가 있어도 나머지 누락을 건드리지 않는다',async()=>{
  const job=createSearch(parse('1~1000'))
  await collectParcels(job,async()=>null)
  for(const id of job.ids)job.drafts.set(id,'산'+Number(id.slice(11,15)))
  const next=correctSearch(job)
  expect(next.ids).toEqual(parse('산1~1000'))
  expect(next.missing).toBe(0)
  expect(requestIds(next,true)).toHaveLength(1000)
  job.drafts.clear()
  job.drafts.set(job.ids[999],'산9999-9999')
  const single=correctSearch(job)
  const only=requestIds(single,true)
  expect(only).toEqual(parse('산9999-9999'))
  await collectParcels(single,async()=>boundary(ids[0]),false,only)
  expect(single.missing).toBe(999)
  expect(single.results.size).toBe(999)
  expect(requestIds(single,true)).toEqual(only)
  await collectParcels(single,async()=>null,false,only)
  expect(single.missing).toBe(1000)
  expect(requestIds(single,true)).toEqual([])
})

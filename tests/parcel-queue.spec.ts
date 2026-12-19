import {test,expect} from '@playwright/test'
import {batchReader,collectParcels,createSearch,lotLabel,orderedRows,stopSearch} from '../src/features/parcels/parcelSearch'
import {parseParcels} from '../src/features/parcels/parcels'
import type {Feature} from 'geojson'

const ids=parseParcels('9900010100','4-1~3')
const polygon=(pnu:string):Feature=>({type:'Feature',properties:{pnu},geometry:{type:'Polygon',
  coordinates:[[[127,38],[127.01,38],[127.01,38.01],[127,38]]]}})

test('중단 전의 늦은 응답은 같은 지번에서 재개한 새 작업을 덮어쓰지 않는다',async()=>{
  const job=createSearch(ids)
  let finish!:(value:Feature)=>void
  let signal!:AbortSignal
  const pending=new Promise<Feature>(resolve=>{finish=resolve})
  const old=collectParcels(job,async(id,s)=>{
    signal=s
    return id===ids[1]?pending:polygon(id)
  })
  await Promise.resolve()
  expect(job.current).toBe(ids[1])
  stopSearch(job)
  expect(signal.aborted).toBe(true)
  const calls:string[]=[]
  await collectParcels(job,async id=>{calls.push(id);return polygon(id)})
  const fresh=job.results.get(ids[1])
  finish(polygon(ids[1]))
  await old
  expect(job.results.get(ids[1])).toBe(fresh)
  expect(calls).toEqual(ids.slice(1))
  expect(job.reason).toBe('')
  expect(orderedRows(job)).toEqual(ids.map(polygon))
})

test('일괄 서버에는 미완료 목록만 한 번 보내고 결과는 입력 순서로 복원한다',async()=>{
  const job=createSearch(ids),calls:string[][]=[]
  await collectParcels(job,batchReader(async pending=>{
    calls.push(pending)
    return [polygon(ids[2]),polygon(ids[0])]
  },ids))
  expect(job.missing).toBe(1)
  expect(job.results.get(ids[1])).toBeNull()
  await collectParcels(job,batchReader(async pending=>{calls.push(pending);return pending.map(polygon)},[ids[1]]))
  expect(calls).toEqual([ids,[ids[1]]])
  expect(job.missing).toBe(0)
  expect(orderedRows(job)).toEqual(ids.map(polygon))
})

test('서버의 중복 필지와 요청 외 필지를 검사한 뒤에만 경계를 반영한다',async()=>{
  for(const bad of [ids[0],'9900010100100040099']){
    const job=createSearch(ids)
    await collectParcels(job,batchReader(async()=>[polygon(ids[0]),polygon(bad)],ids))
    expect(job.results.size).toBe(0)
    expect(job.reason).toMatch(/일치하지|여러/)
  }
})

test('산지번과 1,000개 입력을 복원하고 마지막 지번만 다시 보낸다',async()=>{
  const lots=parseParcels('9900010100','산1-1~999, 산2')
  expect(parseParcels('9900010100',lots.map(lotLabel).join(','))).toEqual(lots)
  const job=createSearch(lots)
  let count=0
  const load=async(id:string)=>{
    if(++count===1000)throw Error('시험 중단')
    return polygon(id)
  }
  await collectParcels(job,load)
  expect(job.results.size).toBe(999)
  await collectParcels(job,load)
  expect(orderedRows(job)).toHaveLength(1000)
  expect(count).toBe(1001)
})

import {expect,test} from '@playwright/test'
import type {XY} from '../src/core/geo'
import {createRoadClient} from '../src/features/roads/roadClient'

type Message={id:number,a:XY,targets:XY[]}
const a:XY=[127,37],b:XY=[127.01,37],c:XY=[127.02,37]
const path={meters:950,line:[a,b],startGap:10,endGap:12}
const instances:FakeWorker[]=[]
class FakeWorker{
  requests:Message[]=[]
  terminated=false
  onmessage:((event:{data:unknown})=>void)|null=null
  onerror:(()=>void)|null=null
  onmessageerror:(()=>void)|null=null
  constructor(){instances.push(this)}
  postMessage(data:Message){this.requests.push(structuredClone(data))}
  terminate(){this.terminated=true}
  reply(value:object,id=this.requests.at(-1)!.id){this.onmessage?.({data:{id,...value}})}
}

const previous=Object.getOwnPropertyDescriptor(globalThis,'Worker')
test.beforeEach(()=>{
  instances.length=0
  Object.defineProperty(globalThis,'Worker',{value:FakeWorker,configurable:true})
})
test.afterEach(()=>{
  if(previous)Object.defineProperty(globalThis,'Worker',previous)
  else Reflect.deleteProperty(globalThis,'Worker')
})

test('도착지 여러 곳의 성공과 실패를 순서대로 받고 같은 워커를 다음 분석에 재사용한다',async()=>{
  const client=createRoadClient(),controller=new AbortController()
  const log:string[]=[]
  const first=client.paths(a,[b,c],controller.signal,v=>log.push(v))
  const worker=instances[0]
  const {id}=worker.requests[0]
  expect(worker.requests).toEqual([{id,a,targets:[b,c]}])
  worker.reply({progress:'준비 중'})
  const result=[path,{error:'주변에 도로가 없습니다.'}]
  worker.reply({result})
  expect(await first).toEqual(result)
  const second=client.paths(a,[b],new AbortController().signal,v=>log.push(v))
  controller.abort()
  expect(instances).toHaveLength(1)
  expect(worker.terminated).toBe(false)
  expect(worker.requests[1].id).not.toBe(id)
  worker.reply({progress:'끝난 요청'},id)
  worker.reply({error:'끝난 요청'},id)
  worker.reply({result:[path]})
  expect(await second).toEqual([path])
  expect(log).toEqual(['준비 중'])
  client.dispose()
  expect(worker.terminated).toBe(true)
})

test('동시 호출은 거부하며 취소된 워커에서 뒤늦게 온 응답은 다음 요청에 섞이지 않는다',async()=>{
  const client=createRoadClient(),controller=new AbortController()
  const log:string[]=[]
  const first=client.paths(a,[b],controller.signal,v=>log.push(v))
  const old=instances[0],late=old.onmessage!,failed=old.onerror!
  await expect(client.paths(a,[c],new AbortController().signal,()=>{})).rejects.toThrow(/진행 중/)
  expect(old.requests).toHaveLength(1)
  controller.abort()
  await expect(first).rejects.toMatchObject({name:'AbortError'})
  expect(old.terminated).toBe(true)
  const next=client.paths(a,[b],new AbortController().signal,v=>log.push(v))
  const worker=instances[1]
  late({data:{id:old.requests[0].id,progress:'취소된 요청'}})
  failed()
  expect(worker.terminated).toBe(false)
  worker.reply({result:[path]})
  expect(await next).toEqual([path])
  expect(log).toEqual([])
  client.dispose()
})

test('이미 취소됐거나 도착지 수가 잘못된 요청은 시작하지 않고 종료 후 호출도 거부한다',async()=>{
  const client=createRoadClient(),signal=new AbortController().signal
  const run=(targets:XY[])=>client.paths(a,targets,signal,()=>{})
  const cancelled=new AbortController()
  cancelled.abort()
  await expect(client.paths(a,[b],cancelled.signal,()=>{})).rejects.toMatchObject({name:'AbortError'})
  await expect(run([])).rejects.toThrow()
  await expect(run(new Array(1))).rejects.toThrow()
  await expect(run([[127,NaN]])).rejects.toThrow()
  await expect(run(Array(10).fill(b))).rejects.toThrow()
  expect(instances).toHaveLength(0)
  const active=run(Array(9).fill(b))
  expect(instances[0].requests[0].targets).toHaveLength(9)
  client.dispose()
  client.dispose()
  await expect(active).rejects.toMatchObject({name:'AbortError'})
  await expect(run([b])).rejects.toThrow()
  expect(instances).toHaveLength(1)
  expect(instances[0].terminated).toBe(true)
})

test('워커 통신 오류나 도로망 손상, 잘못된 결과 건수는 워커를 폐기하고 재시도한다',async()=>{
  const client=createRoadClient()
  for(const fail of [
    (w:FakeWorker)=>w.onerror!(),(w:FakeWorker)=>w.onmessageerror!(),
    (w:FakeWorker)=>w.reply({error:'도로망 형식 오류'}),(w:FakeWorker)=>w.reply({result:[]}),
    (w:FakeWorker)=>w.reply({result:[null]}),
    (w:FakeWorker)=>w.reply({result:[{...path,line:[a,[NaN,37]]}]}),
    (w:FakeWorker)=>w.reply({result:[{...path,meters:0}]})
  ]){
    const result=client.paths(a,[b],new AbortController().signal,()=>{})
    const worker=instances.at(-1)!
    fail(worker)
    await expect(result).rejects.toThrow()
    expect(worker.terminated).toBe(true)
  }
  expect(instances).toHaveLength(7)
  client.dispose()
})

test('주변 도로는 중심 좌표만 복사하고 기존 길찾기 워커와 진행 알림을 공유한다',async()=>{
  const client=createRoadClient(),controller=new AbortController(),log:string[]=[]
  const center=Object.assign([127,37] as XY,{title:'속성은 제외'})
  const result=client.nearby(center,controller.signal,v=>log.push(v))
  const worker=instances[0]
  const {id}=worker.requests[0]
  expect(worker.requests).toEqual([{id,center:a}])
  center[0]=129
  worker.reply({progress:'준비 중'})
  const lines=[[a,[127.001,37]]]
  worker.reply({result:lines})
  expect(await result).toEqual(lines)
  const paths=client.paths(a,[b],new AbortController().signal,()=>{})
  controller.abort()
  await expect(client.nearby(a,new AbortController().signal,()=>{})).rejects.toThrow('진행 중')
  worker.reply({progress:'끝난 요청'},id)
  worker.reply({result:[path]})
  expect(await paths).toEqual([path])
  const empty=client.nearby(a,new AbortController().signal,()=>{})
  worker.reply({result:[]})
  expect(await empty).toEqual([])
  expect(instances).toHaveLength(1)
  expect(log).toEqual(['준비 중'])
  client.dispose()
})

test('주변 도로의 잘못된 입력, 취소, 동시 실행과 손상된 응답을 처리한다',async()=>{
  const client=createRoadClient(),controller=new AbortController(),signal=controller.signal
  for(const p of [[NaN,37],[127,Infinity],[37,127],[0,0]] as XY[])
    await expect(client.nearby(p,signal,()=>{})).rejects.toThrow()
  expect(instances).toHaveLength(0)
  const pending=client.nearby(a,signal,()=>{})
  await expect(client.paths(a,[b],signal,()=>{})).rejects.toThrow('진행 중')
  controller.abort()
  await expect(pending).rejects.toMatchObject({name:'AbortError'})
  await expect(client.nearby(a,signal,()=>{})).rejects.toMatchObject({name:'AbortError'})
  expect(instances[0].terminated).toBe(true)
  for(const result of [[null],[path],[[a]],[[a,a]],[[a,[127,NaN]]],[[a,[129,37]]],Array(6001).fill([a,[127.001,37]])]){
    const request=client.nearby(a,new AbortController().signal,()=>{})
    const worker=instances.at(-1)!
    worker.reply({result})
    await expect(request).rejects.toThrow()
    expect(worker.terminated).toBe(true)
  }
  client.dispose()
  await expect(client.nearby(a,new AbortController().signal,()=>{})).rejects.toMatchObject({name:'AbortError'})
})

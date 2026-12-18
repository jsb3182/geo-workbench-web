import {expect,test} from '@playwright/test'
import {createHash} from 'node:crypto'
import {downloadModel,modelParts,modelSize,readPart} from '../src/features/chat/deviceWeights'

const data=new Uint8Array([71,71,85,70])
const digest=createHash('sha256').update(data).digest('hex')
const fresh=()=>new AbortController().signal

test('모델의 고정된 조각 번호, 용량과 검증값이 일치한다',()=>{
  expect(modelParts).toHaveLength(19)
  expect(modelParts.map(p=>p.length)).toEqual([...Array(18).fill(20*1024*1024),19218112])
  expect(modelParts.reduce((sum,p)=>sum+p.length,0)).toBe(modelSize)
  expect(modelSize).toBe(396705472)
  expect(new Set(modelParts.map(p=>p.sha)).size).toBe(modelParts.length)
  modelParts.forEach((p,i)=>{
    expect(p.sha).toMatch(/^[a-f0-9]{64}$/)
    expect(p.path).toBe('./chat-model/qwen3-ac2d9771/part-'+String(i).padStart(2,'0')+'.bin')
  })
})

test('여러 묶음으로 도착한 바이트를 순서대로 검증하고 수신량을 누적한다',async()=>{
  const amounts:number[]=[]
  const body=new ReadableStream({start(c){c.enqueue(data.slice(0,2));c.enqueue(data.slice(2));c.close()}})
  const part=await readPart(new Response(body),4,digest,fresh(),n=>amounts.push(n))
  expect(new Uint8Array(await part.arrayBuffer())).toEqual(data)
  expect(amounts).toEqual([2,4])
})

test('위장 응답, 짧거나 긴 본문, 같은 길이의 변조 파일도 거절한다',async()=>{
  for(const bad of [
    new Response(data,{status:206}),new Response(null),new Response(data,{headers:{'content-length':'30000'}}),
    new Response(data.slice(1)),new Response(new Uint8Array(5)),new Response(data.slice().reverse())
  ])await expect(readPart(bad,4,digest,fresh(),()=>{})).rejects.toThrow(/모델/)
})

test('본문 제한을 넘거나 중단하면 남은 수신을 취소하고 잠금을 푼다',async()=>{
  for(const overflow of [true,false]){
    const controller=new AbortController()
    let cancelled=0
    const body=new ReadableStream<Uint8Array>({
      start(c){c.enqueue(new Uint8Array(overflow?5:1))},
      cancel(){cancelled++}
    })
    const pending=readPart(new Response(body),4,digest,controller.signal,()=>controller.abort())
    if(overflow)await expect(pending).rejects.toThrow(/모델/)
    else await expect(pending).rejects.toMatchObject({name:'AbortError'})
    expect(cancelled).toBe(1)
    expect(body.locked).toBe(false)
  }
})

test('모델 요청은 같은 출처의 첫 조각에만 보내고 잘못된 응답을 받으면 멈춘다',async()=>{
  const original=Object.getOwnPropertyDescriptor(globalThis,'document')
  const http=globalThis.fetch
  const calls:URL[]=[]
  const signal=fresh()
  const totals:number[]=[]
  try{
    Object.defineProperty(globalThis,'document',{value:{baseURI:'https://example.test/site/#chat'},configurable:true})
    globalThis.fetch=async(url,options)=>{
      calls.push(url as URL)
      expect(options).toMatchObject({mode:'same-origin',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'})
      expect(options?.signal).toBe(signal)
      return new Response(null,{status:404})
    }
    await expect(downloadModel((_,total)=>totals.push(total),signal)).rejects.toThrow(/모델/)
    expect(calls.map(u=>u.href)).toEqual(['https://example.test/site/chat-model/qwen3-ac2d9771/part-00.bin'])
    expect(totals).toEqual([modelSize])
  }finally{
    globalThis.fetch=http
    if(original)Object.defineProperty(globalThis,'document',original)
    else Reflect.deleteProperty(globalThis,'document')
  }
})

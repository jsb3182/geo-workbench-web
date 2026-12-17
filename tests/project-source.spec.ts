import {expect,test} from '@playwright/test'
import {createHash} from 'node:crypto'
import {identifyLayers,sourcePart} from '../src/features/snap/projectSource'
import type {Layer} from '../src/features/snap/snap'

const bytes=(s:string)=>new TextEncoder().encode(s)
const layer=(name:string):Layer=>({name,crs:'4326',faces:[],source:{size:1}})
const part=(name:string,data:string)=>sourcePart(new File([data],name))

test('단일 레이어는 이름과 무관하게 원본 바이트의 SHA-256을 쓰고 같은 이름의 변경을 구분한다',async()=>{
  const a=layer('가.geojson'),b=layer('나.json'),c=layer(a.name)
  const json='{"type":"FeatureCollection","features":[]}'
  await identifyLayers([a],bytes(json))
  await identifyLayers([b],bytes(json))
  await identifyLayers([c],bytes(json+' '))
  expect(a.projectId).toBe(createHash('sha256').update(json).digest('hex'))
  expect(b.projectId).toBe(a.projectId)
  expect(c.projectId).not.toBe(a.projectId)
})

test('SHP 지문은 부속 파일 선택 순서와 대소문자에는 무관하고 원본·부속 바이트와 종류를 구분한다',async()=>{
  async function id(parts:ReturnType<typeof sourcePart>[],main='경계'){
    const l=layer('대상.shp')
    await identifyLayers([l],bytes(main),parts)
    return l.projectId
  }
  const dbf=part('대상.dbf','값'),prj=part('대상.PRJ','좌표계'),shx=part('대상.shx','색인')
  const original=await id([dbf,prj,shx])
  expect(original).toMatch(/^[a-f0-9]{64}$/)
  expect(await id([part('새이름.ShX','색인'),part('새이름.prj','좌표계'),part('새이름.DBF','값')])).toBe(original)
  for(const changed of [[dbf,prj],[dbf,prj,part('대상.shx','변경')],[dbf,part('대상.qpj','좌표계'),shx],
    [part('대상.dbf','다른 값'),prj,shx],[dbf,prj,shx,part('대상.cpg','UTF-8')]])
    expect(await id(changed)).not.toBe(original)
  expect(await id([dbf,prj,shx],'다른 경계')).not.toBe(original)
})

test('묶음 내부의 각 레이어는 고유하고 일부만 남겨도 재조회한 원래 순번과 연결된다',async()=>{
  const layers=['가','나','다'].map(layer),again=['A','B','C'].map(layer)
  await identifyLayers(layers,bytes('묶음'))
  expect(new Set(layers.map(l=>l.projectId)).size).toBe(3)
  for(const l of layers)expect(l.projectId).toMatch(/^[a-f0-9]{64}$/)
  const kept=layers.pop()!
  await identifyLayers(again,bytes('묶음'))
  expect(kept.projectId).toBe(again[2].projectId)
  const changed=['X','Y','Z'].map(layer)
  await identifyLayers(changed,bytes('다른 묶음'))
  expect(kept.projectId).not.toBe(changed[2].projectId)
})

test('WebCrypto를 지원하지 않는 환경에서 파일 열기 자체를 막지 않는다',async()=>{
  const descriptor=Object.getOwnPropertyDescriptor(globalThis,'crypto')
  try{
    Object.defineProperty(globalThis,'crypto',{configurable:true,value:undefined})
    const l=layer('검수.geojson')
    await identifyLayers([l],bytes('일반 자료'))
    expect(l.projectId).toBeUndefined()
  }finally{
    if(descriptor)Object.defineProperty(globalThis,'crypto',descriptor)
    else Reflect.deleteProperty(globalThis,'crypto')
  }
})

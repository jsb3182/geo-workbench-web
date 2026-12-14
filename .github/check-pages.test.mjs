import test from 'node:test'
import assert from 'node:assert/strict'
import {waitForBundle} from './check-pages.mjs'

const args={run:'120',attempt:'2',artifact:'247',token:'local-test'}
const bundle={id:247,name:'github-pages-2',size_in_bytes:820,expired:false,workflow_run:{id:120}}
const list=(...artifacts)=>Response.json({artifacts})

test('목록에서 늦게 발견된 이번 빌드만 허용한다',async()=>{
  const steps=[new Response(null,{status:503}),list(),list(bundle)]
  await waitForBundle(args,async(url,options)=>{
    assert.equal(url,'https://api.github.com/repos/jsb3182/geo-workbench-web/actions/runs/120/artifacts?name=github-pages-2')
    assert.equal(options.redirect,'error')
    return steps.shift()
  },0)
  assert.equal(steps.length,0)
})

test('이전 실행이나 중복, 만료, 빈 파일은 재시도 없이 거절한다',async()=>{
  for(const rows of [[bundle,bundle],[{...bundle,id:246}],[{...bundle,name:'github-pages-1'}],
    [{...bundle,workflow_run:{id:119}}],[{...bundle,expired:true}],[{...bundle,size_in_bytes:0}]]){
    let count=0
    await assert.rejects(waitForBundle(args,async()=>{count++;return list(...rows)},0),/불일치/)
    assert.equal(count,1)
  }
})

test('권한 오류, 식별자 누락, 계속 비어 있는 목록은 게시 전에 중단한다',async()=>{
  await assert.rejects(waitForBundle({...args,artifact:''},()=>assert.fail(),0),/식별자/)
  let calls=0
  await assert.rejects(waitForBundle(args,async()=>{calls++;return new Response(null,{status:403})},0),/403/)
  assert.equal(calls,1)
  calls=0
  await assert.rejects(waitForBundle(args,async()=>{calls++;return list()},0),/확인 시간/)
  assert.equal(calls,6)
})

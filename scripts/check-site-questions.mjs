// AI 저장소가 표준 입력으로 전달한 합성 평가 질문만 사용한다. 개인 질문이나 원본 파일을 저장하지 않는다.
import {readFileSync} from 'node:fs'
import {chromium} from 'playwright'
import {strict as assert} from 'node:assert'

const rows=JSON.parse(readFileSync(0,'utf8').replace(/^\uFEFF/,''))
const gpu=process.argv.includes('--local')
assert.ok(rows.length>0&&rows.every(r=>r.length===3&&typeof r[1]==='string'))
// 빈 대화에서 실제 챗봇의 분기까지 검사한다. 다른 도구를 제안하면 보류로 세지 않는다.
async function chatScores(page){
  const errors=[],scores=[]
  page.on('pageerror',()=>errors.push('화면 오류'))
  page.on('request',req=>{
    if(req.method()==='POST'&&req.url()!=='http://127.0.0.1:18762/site-intent')errors.push('다른 요청')
  })
  const chat=page.getByRole('region',{name:'공간분석 챗봇'})
  const toggle=chat.getByLabel('이 PC의 부지 모델 사용')
  const editor=chat.locator('#analysis-query')
  const article=chat.locator('.conversation article')
  for(const [group,text,expected] of rows){
    if(gpu){
      if(!await toggle.isVisible())await chat.locator('.site-option summary').click()
      assert.equal(await toggle.isChecked(),false)
      await toggle.check()
    }
    await editor.fill(text)
    await editor.press('Enter')
    await chat.locator('.conversation article,.check,.review,.follow').first().waitFor()
    let tab='기타 도구'
    if(await article.count()){
      const reply=await article.locator('p').first().innerText()
      assert.doesNotMatch(reply,/AI 연결|AI 응답 오류|지연|서버 오류/)
      if(await article.getByRole('button',{name:'부지 비교 분석 열기'}).count()){
        const match=reply.match(/^(?:내 PC AI 제안 · )?(조망|그림자|일조|강우|경로|비교) 분석을 열 수 있습니다/)
        tab=match?.[1]??'기타 조건'
      }else if(!await article.locator('.reveal').count())tab='보류'
    }else if(await chat.locator('.follow').count())tab='추가 질문'
    scores.push({group,expected,tab})
    await chat.getByRole('button',{name:'새 대화'}).click()
    await chat.locator('.conversation article,.check,.review,.follow').first().waitFor({state:'detached'})
  }
  assert.deepEqual(errors,[])
  return scores
}

const browser=await chromium.launch({channel:'chrome'})
try{
  const page=await browser.newPage()
  await page.goto('http://127.0.0.1:5179/#chat')
  const scores=process.argv.includes('--chat')?await chatScores(page):await page.evaluate(async({rows,gpu})=>{
    const {interpret}=await import('/src/features/site/ask.ts')
    const model=gpu?(await import('/src/features/site/localIntent.ts')).localIntent:undefined
    const results=[]
    for(const [group,text,expected] of rows){
      let tab
      try{
        const action=await interpret(text,18,true,model,'B')
        // 문항에 요청하지 않은 값이 하나라도 적용되면 분류가 맞아도 시험 실패다.
        if(Object.keys(action).some(k=>k!=='tab'&&k!=='suggested'))throw Error('Unexpected parameter')
        tab=action.tab
      }
      catch(e){
        if(!(e instanceof Error)||!/^[가-힣]/.test(e.message)||/연결|서버|지연|오류/.test(e.message))throw e
        tab='보류'
      }
      results.push({group,expected,tab})
    }
    return results
  },{rows,gpu})
  for(const group of new Set(scores.map(r=>r.group))){
    const part=scores.filter(r=>r.group===group)
    const errors=part.flatMap(({expected,tab},i)=>expected===tab?[]:[(i+1)+'.'+expected+'>'+tab])
    console.log(group,(part.length-errors.length)+'/'+part.length,'오류 번호',errors.join(' '))
  }
}finally{await browser.close()}

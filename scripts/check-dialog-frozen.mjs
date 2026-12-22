// 실제 로컬 모델과 실제 화면을 따로 기록한다. 기본 규칙이 처리한 요청까지 모델로 처리했다고 세지 않는다.
import {strict as assert} from 'node:assert'
import {execFileSync} from 'node:child_process'
import {chromium} from 'playwright'
const group=process.argv[2]??'original'
const suites=new Map([
  ['original',['site_dialog_audit.py',32]],
  ['next',['site_audit_next.py',36]],
  ['unseen',['site_audit_next.py',24]],
  ['release',['site_release_audit.py',30]],
  ['previous',['site_clock_audit.py',140]],
  ['clock',['site_clock_audit.py',30]]
])
assert.ok(suites.has(group))
const [script,count]=suites.get(group)
const groups=JSON.parse(execFileSync('../geo-workbench-ai/build/cuda/Scripts/python.exe',
  ['-B','../geo-workbench-ai/'+script,group],{encoding:'utf8'}))
assert.equal(groups.flat().length,count)
const guest=process.argv.includes('--guest')
const mobile=process.argv.includes('--mobile')
const published=process.argv.includes('--published')
assert.ok(!published||guest,'공개 사이트에서는 개인 PC 모델을 호출하지 않습니다.')
const base=published?'https://geo-workbench-33r.pages.dev':'http://127.0.0.1:5179'
const endpoint='http://127.0.0.1:18762/site-intent'
const browser=await chromium.launch({channel:'chrome'})
const rows=[],problems=[]
try{
  const page=await browser.newPage({serviceWorkers:'block',viewport:mobile?{width:390,height:844}:{width:1440,height:920}})
  const posts=[]
  await page.route('**/*',route=>{
    const r=route.request(),u=r.url()
    if(u===endpoint&&r.method()==='POST')posts.push(u)
    if(u.startsWith(base+'/')&&r.method()==='GET'||!guest&&u===endpoint)return route.continue()
    if(r.method()==='POST')problems.push('외부 POST')
    return route.abort()
  })
  page.on('pageerror',()=>problems.push('화면 오류'))
  await page.goto(base+'/#chat')
  const chat=page.getByRole('region',{name:'공간분석 챗봇'})
  const toggle=chat.getByLabel('이 PC의 부지 모델 사용')
  const editor=chat.locator('#analysis-query')
  const answers=chat.locator('.conversation article')
  for(const [group,turns] of groups.entries()){
    if(!guest){
      if(!await toggle.isVisible())await chat.locator('.site-option summary').click()
      await toggle.check()
    }
    for(const [turn,[expected,textGoal,q]] of turns.entries()){
      const prediction=guest?null:await page.evaluate(async({endpoint,q})=>{
        const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({question:q})})
        return r.ok?(await r.json()).intent:'HTTP '+r.status
      },{endpoint,q})
      if(!guest)assert.match(prediction,/^(?:[ABCDEFX]|HTTP 400)$/)
      const start=posts.length,n=await answers.count()
      await editor.fill(q)
      await editor.press('Enter')
      await answers.nth(n).or(chat.locator('.check,.review,.follow')).first().waitFor()
      const card=await answers.count()>n?answers.nth(n):chat.locator('.check,.review,.follow').first()
      const text=(await card.innerText()).split('\n').filter(x=>x!==q&&x.trim())[0]
      const open=await card.getByRole('button',{name:'부지 비교 분석 열기'}).count()
      const response=open?text.replace(/^내 PC AI 제안 · /,'').split(' 분석을 열')[0]:
        await card.locator('button.primary').count()?'다른 도구':
        /지원하지|법률|가상 조건|금지|보호|하지 않/.test(text)?'보류':/알려|어떤|선택|조건|질문|입력|확인/.test(text)?'질문':'기타'
      const confirmed=open?'열기 대기':response==='다른 도구'?'검토 대기':'미실행'
      assert.equal(await page.getByRole('region',{name:'부지 비교 분석'}).count(),0)
      rows.push({id:(group+1)+'.'+(turn+1),q,expected,prediction,textGoal,response,text,confirmed,model:posts.length>start})
      if(turn+1<turns.length&&await chat.locator('.check,.review').count())await chat.locator('.check,.review').getByRole('button',{name:'취소',exact:true}).click()
    }
    await chat.getByRole('button',{name:'새 대화'}).click()
    await answers.first().waitFor({state:'detached'})
  }
  assert.deepEqual(problems,[])
  if(guest)assert.equal(posts.length,0)
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false)
  for(const r of rows)console.log(JSON.stringify(r))
}finally{await browser.close()}

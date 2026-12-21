// 로컬 GPU와 실제 공개 표고를 쓰는 인수 검사. 주소·키·파일은 넘기지 않는다.
import {chromium} from 'playwright'
import {strict as assert} from 'node:assert'

const browser=await chromium.launch({channel:'chrome'})
try{
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true})
  const sent=[],unexpected=[]
  page.on('request',request=>{
    if(request.method()!=='POST')return
    const url=new URL(request.url())
    if(url.origin==='http://127.0.0.1:18762'&&url.pathname==='/site-intent')sent.push(request.postDataJSON())
    else unexpected.push(url.pathname)
  })
  await page.goto('http://127.0.0.1:5179/#chat')
  const chat=page.getByRole('region',{name:'공간분석 챗봇'})
  await chat.locator('summary',{hasText:'내 PC 부지 AI'}).tap()
  const local=chat.getByLabel('이 PC의 부지 모델 사용')
  assert.equal(await local.isChecked(),false)
  await local.check()
  const query=chat.locator('#analysis-query')
  const question='저기까지 사이에 뭐 걸리는 게 있을까'
  await query.fill(question)
  await query.press('Enter')
  await chat.getByText(/내 PC AI 제안 · 조망/).waitFor()
  assert.deepEqual(sent,[{question}])
  await chat.getByRole('button',{name:'부지 비교 분석 열기'}).tap()
  const panel=page.getByRole('region',{name:'부지 비교 분석'})
  const button=name=>panel.getByRole('button',{name,exact:true})
  await panel.getByRole('application',{name:'부지 분석 지도'}).waitFor()
  assert.equal(await button('조망').getAttribute('aria-pressed'),'true')
  const later='둘 중 뭘로 했을 때 얼마나 달라지는지 볼래'
  await panel.getByLabel('부지 질문').fill(later)
  await button('조건 반영').tap()
  await button('비교 선택').waitFor()
  assert.equal(await button('조망').getAttribute('aria-pressed'),'true')
  await button('비교 선택').tap()
  assert.equal(await button('비교').getAttribute('aria-pressed'),'true')
  assert.equal(await panel.getByText('계산 완료',{exact:true}).count(),0)
  await button('두 안 계산').tap()
  await panel.getByText('계산 완료',{exact:true}).waitFor()
  assert.equal(await panel.locator('.results tbody tr').count(),13)
  await button('새 질문').tap()
  assert.equal(await panel.getByLabel('이 PC의 부지 모델 사용').isChecked(),false)
  assert.deepEqual(sent,[{question},{question:later}])
  assert.deepEqual(unexpected,[])
  console.log('실제 GPU 2회 · 제안 직접 확인 · 비교 결과 13행 · 새 질문 초기화 · 외부 POST 0건')
}finally{await browser.close()}

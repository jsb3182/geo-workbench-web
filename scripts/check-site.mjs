// 실제 공개 표고 타일만 읽는 별도 인수 시험. Vue 개발 서버에서 실행한다.
import {chromium} from 'playwright'
import {strict as assert} from 'node:assert'

const browser=await chromium.launch({channel:'chrome'})
try{
  const page=await browser.newPage({viewport:{width:390,height:820}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.name))
  await page.goto('http://127.0.0.1:5179/#terrain')
  const picker=page.locator('.national-select')
  await picker.getByLabel('경도',{exact:true}).fill('127')
  await picker.getByLabel('위도',{exact:true}).fill('37.5')
  await picker.getByRole('button',{name:'부지 비교 분석'}).click()
  const root=page.getByRole('region',{name:'부지 비교 분석'})
  const b=name=>root.getByRole('button',{name,exact:true})
  await root.getByLabel('분석 자료').selectOption('wide')
  await root.locator('canvas').waitFor()
  await b('두 안 계산').click()
  await root.getByText('계산 완료',{exact:true}).waitFor()
  const areas=(await root.locator('.results tbody tr').allInnerTexts()).slice(0,4).map(t=>Number(t.split('\t')[1].replaceAll(',','')))
  const verdict=await page.evaluate(async()=>{
    const {loadSite,defaults}=await import('/src/features/site/siteSource.ts')
    const {views}=await import('/src/features/site/sight.ts')
    const site=await loadSite([127,37.5],'wide',AbortSignal.timeout(30000))
    const g=site.grid,v=defaults(g),ref=views(g,v)
    const counts=[0,0,0,0]
    let mismatch=0
    // 광역 중심을 원점으로 놓고 필요 경사각의 탄젠트 최댓값을 목표 경사와 비교한다.
    // 계산기와 같은 최근접 칸 규약을 쓰되 시선 높이 보간 또는 단면 함수를 호출하지 않는다.
    const z0=g.z[v.from]+v.eye
    for(let row=-30;row<=30;row++)for(let col=-30;col<=30;col++){
      const n=Math.max(Math.abs(col),Math.abs(row)),distance=Math.hypot(row,col)*30
      const dest=v.from+row*61+col
      let expected
      if(distance>900)expected=0
      else if(!Number.isFinite(g.z[dest]+z0))expected=3
      else if(n<2)expected=1
      else{
        let maxSlope=-Infinity
        for(let step=1;step<n;step++){
          const j=Math.floor(row*step/n+.5),i=Math.floor(col*step/n+.5)
          const height=g.z[v.from+j*61+i]
          maxSlope=Math.max(maxSlope,(height-z0)/(distance*step/n))
        }
        expected=Number.isNaN(maxSlope)?3:maxSlope>(g.z[dest]+v.target-z0)/distance+1e-8?2:1
      }
      counts[expected]++
      if(expected!==ref.cells[dest])mismatch++
    }
    return {mismatch,areas:[1,2,3,0].map(k=>counts[k]*900),version:site.built}
  })
  assert.equal(verdict.mismatch,0)
  assert.deepEqual(areas,verdict.areas)
  assert.equal(areas.reduce((a,b)=>a+b),1830**2)
  assert.deepEqual(errors,[])
  console.log('광역 격자 3721개 대조',verdict)
}finally{await browser.close()}

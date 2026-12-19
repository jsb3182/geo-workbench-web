import {test,expect,type Page} from '@playwright/test'

const click=(page:Page,name:string)=>page.getByRole('button',{name,exact:true}).first().click()
const panel=(page:Page)=>page.getByRole('region',{name:'지번 조회 현황'})
const sent=(page:Page)=>page.evaluate(()=>(window as any).requestedLots)
const lookup=(page:Page)=>page.locator('.row').getByRole('button',{name:'필지 검색',exact:true}).click()

// 실제 지번과 키를 쓰지 않고 격리 프레임에 전달할 응답만 바꾼다.
async function setup(page:Page,results:string[],lots='4-1~3, -1'){
  await page.route('**/map-config',r=>r.fulfill({json:{key:''}}))
  await page.route('https://api.vworld.kr/**',r=>r.abort())
  await page.addInitScript(results=>{
    const requests:string[]=[]
    ;(window as any).requestedLots=requests
    const d=Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype,'srcdoc')!
    Object.defineProperty(HTMLIFrameElement.prototype,'srcdoc',{...d,set(html:string){
      if(!html.includes('api.vworld.kr/req/data'))return d.set!.call(this,html)
      const url=new URL(html.match(/src="([^"]+)"/)![1].replaceAll('&amp;','&'))
      const id=url.searchParams.get('attrFilter')!.slice(6)
      const action=results[requests.length]
      requests.push(id.slice(-4))
      const x=127+Number(id.slice(-4))*.01
      const coordinates=[[[x,38],[x+.001,38],[x+.001,38.001],[x,38]]]
      const f={type:'Feature',properties:{PNU:action==='wrong'?id.slice(0,-1)+'9':id},
        geometry:{type:'Polygon',coordinates:action==='bad'?[]:coordinates}}
      const response=action==='pause'?{status:'ERROR',error:{code:'OVER_REQUEST_LIMIT',text:'감춘 원문'}}:
        action==='offline'?null:action==='none'?{status:'NOT_FOUND'}:
        {status:'OK',record:{total:action==='many'?2:1},result:{featureCollection:{features:[f]}}}
      d.set!.call(this,'<script>'+(action==='wait'?'window.onmessage=()=>':'')+
        'parent.postMessage('+JSON.stringify({response})+',"*")<\/script>')
    }})
  },results)
  await page.goto('./#parcels')
  const narrow=await page.evaluate(()=>innerWidth<720)
  if(narrow)await click(page,'작업 패널 열기 또는 닫기')
  await click(page,'하이브리드')
  await page.getByLabel('인증키',{exact:true}).fill(crypto.randomUUID())
  await click(page,'적용')
  if(narrow)await click(page,'작업 패널 열기 또는 닫기')
  await page.getByLabel('법정동 코드').fill('9900010100')
  await page.getByLabel('지번 목록').fill(lots)
  await lookup(page)
}

test.describe('다중 지번 복구',()=>{
  test.skip(process.env.TEST_DEMO!=='1','공개 지도의 합성 응답으로 검사한다.')

  test('통신이 끊기면 경계만 미리 보고 탭 이동 후 남은 필지부터 조회한다',async({page})=>{
    await setup(page,['ok','offline','ok','ok'])
    await expect(panel(page)).toContainText('미완료 2')
    await expect(panel(page)).toContainText('연결 상태')
    await expect(panel(page).locator('.list button').first()).toBeEnabled()
    await expect(panel(page).locator('.list button').last()).toBeDisabled()
    await expect(page.locator('.connection')).toContainText('1개 객체')
    await expect(page.locator('.export')).toHaveCount(0)
    await click(page,'데이터 추출')
    await page.getByLabel('범위').selectOption('선택 필지')
    await click(page,'레이어 조회')
    await expect(page.locator('.notice')).toContainText('경계')
    await click(page,'필지 검색')
    await expect(page.locator('.connection')).toContainText('1개 객체')
    expect(await sent(page)).toEqual(['0001','0002'])
    await click(page,'남은 지번 이어서 조회')
    await expect(page.getByText('3개 필지 선택')).toBeVisible()
    await expect(page.locator('.export')).toBeVisible()
    expect(await sent(page)).toEqual(['0001','0002','0002','0003'])
    await click(page,'경계 합치기')
    await expect(page.getByText('1개 필지 선택')).toBeVisible()
    await expect(panel(page)).toHaveCount(0)
  })

  test('키 교체 뒤 미완료 지번만 보내고 그 전에는 챗봇 면적 합계와 합치기를 막는다',async({page})=>{
    await setup(page,['ok','ok','pause','ok'])
    await expect(panel(page)).toContainText('이용 한도')
    await expect(panel(page)).not.toContainText('감춘 원문')
    await expect(page.getByRole('button',{name:'경계 합치기'})).toHaveCount(0)
    await click(page,'AI 브리핑 / 공간분석 챗봇')
    const box=page.locator('#analysis-query')
    await box.fill('면적 합계')
    await box.press('Enter')
    await expect(page.locator('aside')).toContainText('모든 지번')
    await expect(page.locator('aside')).not.toContainText('합계는 약')
    await click(page,'AI 브리핑 / 공간분석 챗봇')
    await click(page,'브이월드 키 설정')
    await page.getByLabel('인증키',{exact:true}).fill(crypto.randomUUID())
    await click(page,'적용')
    await click(page,'남은 지번 이어서 조회')
    await expect(page.getByText('3개 필지 선택')).toBeVisible()
    expect(await sent(page)).toEqual(['0001','0002','0003','0003'])
  })

  test('중단하면 프레임을 닫고 재개 중 입력을 바꾸면 이전 경계와 진행 상태를 비운다',async({page})=>{
    await setup(page,['ok','wait','wait'])
    await expect.poll(()=>sent(page)).toEqual(['0001','0002'])
    await click(page,'조회 중단')
    await expect(page.locator('iframe[sandbox]')).toHaveCount(0)
    await expect(panel(page)).toContainText('미완료 2')
    await click(page,'남은 지번 이어서 조회')
    await expect.poll(()=>sent(page)).toEqual(['0001','0002','0002'])
    await page.getByLabel('지번 목록').fill('산1')
    await expect(page.locator('iframe[sandbox]')).toHaveCount(0)
    await expect(panel(page)).toHaveCount(0)
    await expect(page.locator('.connection')).toContainText('0개 객체')
    await expect(page.locator('.export')).toHaveCount(0)
  })

  test('경계 없음과 통신 장애를 구분하고 없는 지번만 따로 다시 확인한다',async({page})=>{
    await setup(page,['none','ok','offline','ok','ok'])
    await expect(panel(page)).toContainText('미완료 1')
    await expect(panel(page)).toContainText('경계 없음 1')
    await click(page,'남은 지번 이어서 조회')
    await expect(panel(page)).toContainText('미완료 0')
    await expect(page.locator('.export')).toHaveCount(0)
    await expect(page.getByRole('button',{name:'경계 합치기'})).toHaveCount(0)
    await click(page,'경계 없는 지번 재조회')
    await expect(page.getByText('3개 필지 선택')).toBeVisible()
    expect(await sent(page)).toEqual(['0001','0002','0003','0003','0001'])
    await expect(panel(page).locator('.list button').first()).toContainText('9900010100100040001')
  })

  test('다른 필지 번호, 중복 경계와 비어 있는 도형을 완료로 기록하지 않는다',async({page})=>{
    await setup(page,['wrong','many','bad','ok'],'4-1')
    for(const reason of ['일치하지','여러','도형']){
      await expect(panel(page)).toContainText(reason)
      await expect(page.locator('.export')).toHaveCount(0)
      await click(page,'남은 지번 이어서 조회')
    }
    await expect(page.getByText('1개 필지 선택')).toBeVisible()
    expect(await sent(page)).toEqual(Array(4).fill('0001'))
  })

  test('조회 중 다른 메뉴를 열면 요청을 멈추고 돌아와도 자동 전송하지 않는다',async({page})=>{
    await setup(page,['ok','wait','ok','ok'])
    await expect.poll(()=>sent(page)).toEqual(['0001','0002'])
    await click(page,'지오코딩')
    await expect(page.locator('iframe[sandbox]')).toHaveCount(0)
    await click(page,'필지 검색')
    await expect(panel(page)).toContainText('미완료 2')
    expect(await sent(page)).toEqual(['0001','0002'])
    await click(page,'남은 지번 이어서 조회')
    await expect(page.getByText('3개 필지 선택')).toBeVisible()
    expect(await sent(page)).toEqual(['0001','0002','0002','0003'])
  })

  test('응답을 기다리며 고른 지번 페이지는 중단하고 이어서 조회해도 유지한다',async({page})=>{
    await page.setViewportSize({width:360,height:760})
    await setup(page,['ok','wait','offline'],'4-1~21')
    await expect.poll(()=>sent(page)).toEqual(['0001','0002'])
    await click(page,'다음 지번')
    const row=panel(page).locator('.list button')
    await expect(row).toHaveCount(1)
    await click(page,'조회 중단')
    await expect(panel(page)).toContainText('조회를 중단했습니다.')
    await expect(row).toHaveCount(1)
    await click(page,'남은 지번 이어서 조회')
    await expect(panel(page)).toContainText('연결 상태')
    await expect(row).toHaveCount(1)
    await expect(row).toContainText('4-21')
    expect(await sent(page)).toEqual(['0001','0002','0002'])
  })

  test('휴대전화에서 페이지를 나눠 보고 조회를 초기화하면 전송 없이 지번 입력을 유지한다',async({page})=>{
    await page.setViewportSize({width:360,height:760})
    await setup(page,['ok','offline'],'4-1~21')
    await expect(panel(page)).toContainText('연결 상태')
    await expect(panel(page)).toContainText('미완료 20')
    await expect(panel(page).locator('.list button')).toHaveCount(20)
    await click(page,'다음 지번')
    await expect(panel(page).locator('.list button')).toHaveCount(1)
    await expect(panel(page)).toContainText('4-21')
    expect(await page.locator('.scroll').evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1)
    await click(page,'조회 초기화')
    await expect(panel(page)).toHaveCount(0)
    await expect(page.getByLabel('지번 목록')).toHaveValue('4-1~21')
    await click(page,'PNU 변환')
    await expect(panel(page).locator('.list button').first()).toContainText('4-1')
    expect(await sent(page)).toEqual(['0001','0002'])
  })
})

import {test,expect,type Page} from '@playwright/test'
import {readFile} from 'node:fs/promises'

const click=(page:Page,name:string)=>page.getByRole('button',{name,exact:true}).first().click()
const data=(s:string)=>({name:'입력.csv',mimeType:'text/csv',buffer:Buffer.from(s)})
test('도구 전환 후에도 일괄 결과만 내보내고 새 입력은 이전 결과를 제거한다',async({page})=>{
  test.skip(process.env.TEST_DEMO!=='1','공개판 처리 검사')
  await page.goto('./')
  await click(page,'예제')
  await click(page,'파일 일괄')
  const file=page.locator('input[type=file]:not([multiple])')
  await file.setInputFiles(data('주소,별칭\n수림동 4-1,개별시험\n수림동 4-3,추가시험'))
  await click(page,'일괄 지오코딩')
  await expect(page.getByText(/2 \/ 2건 처리/)).toBeVisible()
  await click(page,'필지 검색')
  await click(page,'데이터 추출')
  await expect(page.getByRole('button',{name:'다운로드'})).toHaveCount(0)
  await click(page,'스냅 검수')
  await click(page,'지오코딩')
  await expect(page.locator('.connection')).toContainText('2개 객체')
  await page.getByLabel('파일 형식').selectOption('csv')
  const wait=page.waitForEvent('download')
  await click(page,'다운로드')
  const csv=await readFile(await (await wait).path(),'utf8')
  expect(csv.trim().split(/\r?\n/)).toHaveLength(3)
  expect(csv).toContain('개별시험')
  await page.getByLabel('주소 열').selectOption('별칭')
  await expect(page.getByRole('button',{name:'다운로드'})).toHaveCount(0)
  await file.setInputFiles(data('주소\n수림동 4-1'))
  await expect(page.locator('.connection')).toContainText('0개 객체')
})
test('좌표 변환은 빈 숫자, 범위 오류를 거절하고 변경 시 이전 결과를 지운다',async({page})=>{
  await page.goto('./')
  await click(page,'좌표 변환')
  const input=page.locator('textarea').first()
  await click(page,'변환 실행')
  await expect(page.locator('output')).toContainText('200000')
  for(const text of ['127,',',38','127,,38','127, 100','127 38\n181 35']){
    await input.fill(text)
    await expect(page.locator('output')).toHaveCount(0)
    await click(page,'변환 실행')
    await expect(page.locator('.notice')).toContainText(/줄|범위/)
  }
  await input.fill('127, 38\n127 38')
  await click(page,'변환 실행')
  await expect(page.locator('output')).toHaveText(/200000.*200000/s)
})
test('새로운 탭은 뒤늦은 주소 응답으로 변경되지 않는다',async({page})=>{
  test.skip(process.env.TEST_DEMO!=='1','공개판 주소 처리 검사')
  await page.route('**/map-config',route=>route.fulfill({json:{key:''}}))
  await page.route('https://api.vworld.kr/**',route=>route.abort())
  // 불투명 출처의 JSONP 프레임은 브라우저 경로 가로채기 대상에 포함되지 않는다.
  await page.addInitScript(()=>{
    const descriptor=Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype,'srcdoc')!
    Object.defineProperty(HTMLIFrameElement.prototype,'srcdoc',{...descriptor,set(html:string){
      if(!html.includes('api.vworld.kr/req/address'))return descriptor.set!.call(this,html)
      const response=JSON.stringify({response:{status:'OK',refined:{text:'합성주소',structure:{level4LC:'9900010100',level4AC:'9900010200'}},result:{point:{x:'127',y:'38'}}}})
      descriptor.set!.call(this,'<script>window.onmessage=()=>parent.postMessage('+response+',"*")<\/script>')
    }})
  })
  await page.goto('./')
  await click(page,'하이브리드')
  await page.getByLabel('인증키',{exact:true}).fill(crypto.randomUUID())
  await click(page,'적용')
  const reply=async()=>{
    const frame=page.locator('iframe[sandbox]')
    await expect(frame).toHaveCount(1)
    await frame.contentFrame().locator('body').waitFor({state:'attached'})
    await frame.evaluate(el=>(el as HTMLIFrameElement).contentWindow?.postMessage('응답','*'))
  }
  await page.getByLabel('주소',{exact:true}).fill('합성주소')
  await click(page,'주소 검색')
  await click(page,'스냅 검수')
  await reply()
  await expect(page.locator('main')).toHaveAttribute('aria-busy','false')
  await expect(page.locator('.connection')).toContainText('0개 객체')
  await click(page,'지오코딩')
  await click(page,'주소 검색')
  await reply()
  await expect(page.locator('.result')).toContainText('9900010100')
  await expect(page.locator('.result')).toContainText('9900010200')
})
test('예제의 없는 주소를 다시 검색하면 이전 위치와 결과가 남지 않는다',async({page})=>{
  test.skip(process.env.TEST_DEMO!=='1','공개판 합성 주소 검사')
  await page.goto('./')
  await click(page,'예제')
  await page.getByLabel('주소',{exact:true}).fill('수림동 4-1')
  await click(page,'주소 검색')
  await expect(page.locator('.result')).toContainText('수림동 4-1')
  await page.getByLabel('주소',{exact:true}).fill('미일치')
  await click(page,'주소 검색')
  await expect(page.locator('.notice')).toContainText('예제')
  await expect(page.locator('.result')).toHaveCount(0)
  await expect(page.locator('.connection')).toContainText('0개 객체')
})

test('장소는 정확한 이름을 우선하며 법정동 코드와 필지 번호를 구분한다',async({page})=>{
  test.skip(process.env.TEST_DEMO!=='1','공개판 검색 검사')
  await page.route('**/map-config',route=>route.fulfill({json:{key:''}}))
  await page.route('https://api.vworld.kr/**',route=>route.abort())
  await page.addInitScript(()=>{
    const descriptor=Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype,'srcdoc')!
    Object.defineProperty(HTMLIFrameElement.prototype,'srcdoc',{...descriptor,set(html:string){
      const point={x:127,y:38}
      const pnu='9900010100100040001'
      const items=['합성청사 부속동','합성청사'].map(title=>({title,point}))
      const feature={type:'Feature',properties:{pnu},geometry:{type:'Polygon',coordinates:[[[127,38],[127.001,38],[127.001,38.001],[127,38]]]}}
      const r=html.includes('/req/search')?{result:{items}}:html.includes('/req/data')?
        {record:{total:1},result:{featureCollection:{features:[feature]}}}:
        {refined:{text:'합성동 4-1',structure:{level4LC:pnu}},result:{point}}
      descriptor.set!.call(this,'<script>parent.postMessage('+JSON.stringify({response:{status:'OK',...r}})+',"*")<\/script>')
    }})
  })
  await page.goto('./')
  await click(page,'하이브리드')
  await page.getByLabel('인증키',{exact:true}).fill(crypto.randomUUID())
  await click(page,'적용')
  await page.getByLabel('장소명').check()
  await page.locator('form input').fill('합성청사')
  await click(page,'장소 검색')
  await expect(page.locator('.result h2')).toHaveText('합성청사')
  await page.getByLabel('지번주소').check()
  await page.locator('form input').fill('합성동 4-1')
  await click(page,'주소 검색')
  await expect(page.getByText('9900010100',{exact:true})).toBeVisible()
  await click(page,'이 필지 조회')
  await expect(page.getByLabel('법정동 코드')).toHaveValue('9900010100')
  await expect(page.getByLabel('지번 목록')).toHaveValue('4-1')
  await expect(page.getByText('1개 필지 선택')).toBeVisible()
  await click(page,'데이터 추출')
  await expect(page.locator('.export')).toHaveCount(0)
  await click(page,'레이어 조회')
  await expect(page.locator('.export')).toBeVisible()
})

import {test,expect,type Page} from '@playwright/test'
import {readTable} from '../src/features/table/tableIO'
import {readFile} from 'node:fs/promises'
const click=(page:Page,name:string)=>page.getByRole('button',{name,exact:true}).click()
async function enter(page:Page){
  await page.route('**/map-config',r=>r.fulfill({json:{key:''}}))
  await page.route('https://api.vworld.kr/**',r=>r.abort())
  await page.addInitScript(()=>{
    const records:string[]=[]
    ;(window as any).queries=records
    const d=Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype,'srcdoc')!
    Object.defineProperty(HTMLIFrameElement.prototype,'srcdoc',{...d,set(html:string){
      if(!html.includes('api.vworld.kr/req/'))return d.set!.call(this,html)
      const url=new URL(html.match(/src="([^"]+)"/)![1].replaceAll('&amp;','&'))
      const address=url.searchParams.get('address')
      const key=address||url.searchParams.get('attrFilter')||''
      records.push(key)
      const pnu='9900010100100040001'
      const f={type:'Feature',properties:{pnu},geometry:{type:'Polygon',coordinates:[[[127,38],[127.01,38],[127.01,38.01],[127,38]]]}}
      const response=key.includes('미등록')?{status:'NOT_FOUND'}:key.includes('거절')?{status:'ERROR'}:
        address?{status:'OK',refined:{text:key,structure:{level4LC:pnu}},result:{point:{x:127,y:38}}}:
        {status:'OK',result:{featureCollection:{features:[f]}}}
      const wait=key.includes('지연')?'window.onmessage=()=>':''
      d.set!.call(this,'<script>'+wait+'parent.postMessage('+JSON.stringify({response})+',"*")<\/script>')
    }})
  })
  await page.goto('./#batch')
  await click(page,'하이브리드')
  await page.getByLabel('인증키',{exact:true}).fill(crypto.randomUUID())
  await click(page,'적용')
}
const calls=(page:Page)=>page.evaluate(()=>(window as any).queries)
const put=(page:Page,text:string)=>page.getByLabel('주소 파일').setInputFiles({name:'표.csv',mimeType:'text/csv',buffer:Buffer.from(text)})
test('외부 조회는 명시적으로 허용한 주소만 한 번씩 요청하고 원본 열과 수식은 보내지 않는다',async({page})=>{
  await enter(page)
  await put(page,'이름,주소\n비공개,가상로 1\n개인,가상로  1\n담당,미등록길 2\n시험,거절로 3\n제외,=1+1')
  const run=page.getByRole('button',{name:'일괄 지오코딩',exact:true})
  await expect(run).toBeDisabled()
  await page.getByLabel('지역 단서').fill('수림시')
  expect(await calls(page)).toEqual([])
  await page.getByLabel('브이월드 전송 동의').check()
  await run.click()
  const stats=page.getByRole('group',{name:'처리 상태'})
  await expect(stats).toContainText('성공 1')
  await expect(stats).toContainText('중복 1')
  await expect(stats).toContainText('미일치 1')
  await expect(stats).toContainText('실패 2')
  expect(await calls(page)).toEqual(['수림시 가상로 1','수림시 미등록길 2','수림시 거절로 3'])
  await expect(run).toBeDisabled()
  await page.getByLabel('브이월드 전송 동의').check()
  await click(page,'PNU 필지 조회')
  await expect(stats).toContainText('실패 3')
  expect((await calls(page)).slice(3)).toEqual(['pnu:=:9900010100100040001'])
  await expect(page.locator('.connection')).toContainText('1개 객체')
  const [d]=await Promise.all([page.waitForEvent('download'),click(page,'Excel 결과')])
  const data=await readTable('결과.xlsx',await readFile(await d.path()))
  expect(data.rows[0].values.pnu).toBe('9900010100100040001')
  expect(data.rows[0].values.이름).toBe('비공개')
})
test('중단 후 도착한 지오코딩 응답은 다음 주소를 요청하거나 작업 결과를 덮어쓰지 않는다',async({page})=>{
  await enter(page)
  await put(page,'주소\n수림시 지연로 1\n수림시 가상로 2')
  await page.getByLabel('브이월드 전송 동의').check()
  await click(page,'일괄 지오코딩')
  const frame=page.locator('iframe[sandbox]')
  await frame.contentFrame().locator('body').waitFor({state:'attached'})
  await click(page,'중단')
  await frame.evaluate(el=>(el as HTMLIFrameElement).contentWindow?.postMessage('응답','*'))
  await expect(frame).toHaveCount(0)
  expect(await calls(page)).toEqual(['수림시 지연로 1'])
  await expect(page.getByRole('group',{name:'처리 상태'})).toHaveCount(0)
})
test('공용 조회 잔량 0일 때 후속 네트워크를 건너뛰고 재처리 사유를 남긴다',async()=>{
  const {lookup}=await import('../src/features/table/tableLookup')
  const {publicQueries}=await import('../src/api/vworld')
  const row={line:2,cells:[],values:{}}
  publicQueries.value=20
  try{
    const run=lookup({real:true,kind:'ROAD',token:'',shared:true,current:()=>true,local:async()=>{throw Error('호출 금지')}})
    const result=await run('points',row,'수림로 1','수림로 1','')
    expect(result.status).toBe('실패')
    expect(result.reason).toContain('한도')
  }finally{publicQueries.value=0}
})

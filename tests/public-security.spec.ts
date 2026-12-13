import {test,expect} from '@playwright/test'
import {createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'
const base='https://geo-workbench-33r.pages.dev'
test('운영 보안 정책 아래 브이월드 격리 검색·검수 워커·아이콘이 동작한다',async({page,baseURL})=>{
  test.skip(process.env.TEST_DEMO!=='1','공개 빌드 전용')
  const file=await readFile('public/_headers','utf8')
  const policies=file.split(/\r?\n\s*\r?\n/).filter(x=>['/*','/'].includes(x.split(/\r?\n/)[0]))
    .map(b=>b.match(/Content-Security-Policy: (.*)/)?.[1]||'').join(', ')
  expect(policies).toContain("script-src-attr 'none'")
  expect(policies).toContain("script-src 'self' 'wasm-unsafe-eval'")
  expect(policies).not.toContain("'unsafe-eval'")
  const errors:string[]=[]
  // 격리 프레임의 외부 응답만 고정된 합성 응답으로 바꾼다. 앱 콜백 해시는 실제 정책을 그대로 쓴다.
  const fixture='onResult('+JSON.stringify({response:{status:'OK',result:{point:{x:'127',y:'38'}},refined:{text:'가상로 12',structure:{}}}})+')'
  const hash=createHash('sha256').update(fixture).digest('base64')
  const simulated=policies.replace("script-src 'self'","script-src 'self' 'sha256-"+hash+"'")
  await page.addInitScript(code=>{
    const d=Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype,'srcdoc')!
    Object.defineProperty(HTMLIFrameElement.prototype,'srcdoc',{...d,set(html:string){
      if(html.includes('api.vworld.kr/req/address')){
        const prefix=html.split('<script src=')[0]
        return d.set!.call(this,prefix+'<script>'+code+'</script>')
      }
      return d.set!.call(this,html)
    }})
  },fixture)
  page.on('console',m=>{if(/content security policy|violates the following/i.test(m.text()))errors.push('정책 차단')})
  const key=crypto.randomUUID()
  await page.context().route('**/*',async r=>{
    const u=new URL(r.request().url())
    if(u.origin===base){
      if(u.pathname==='/map-config')return r.fulfill({json:{key}})
      if(u.pathname.startsWith('/roads/'))return r.abort()
      const res=await page.request.get(new URL(u.pathname,baseURL!).href)
      return r.fulfill({response:res,headers:{...res.headers(),...(u.pathname==='/'?{'Content-Security-Policy':simulated}:{})}})
    }
    return r.abort()
  })
  await page.goto(base+'/')
  await expect(page.locator('link[rel=icon]')).toHaveCount(1)
  await expect(page.getByText('장소명',{exact:true})).toBeVisible()
  await page.getByLabel('주소',{exact:true}).fill('검증용 주소')
  await page.getByRole('button',{name:'주소 검색',exact:true}).click()
  await expect(page.getByText('가상로 12',{exact:true}).first()).toBeVisible()
  await page.getByRole('button',{name:'경계 검수 예제'}).click()
  await expect(page.getByText('2개 면 검사 완료')).toBeVisible()
  expect(errors).toEqual([])
})

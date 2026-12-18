import type {Page} from '@playwright/test'

const pick=(page:Page)=>page.getByRole('dialog',{name:'장소 선택'})
export const button=(page:Page,name:string)=>page.getByRole('button',{name,exact:true})
export const names=['서울특별시 가람구 가온로 11','부산광역시 누리구 새봄로 22']

// 지도 타일과 장소 응답을 모두 대체해 공용 키와 실제 위치를 쓰지 않는다.
export async function fixture(page:Page,chat=true,reply?:(query:string,page:number)=>unknown){
  const terms:string[]=[],zones:string[]=[],leaks:string[]=[]
  let deliver:()=>void
  const later=new Promise<void>(done=>{deliver=done})
  await page.route('**/map-config',r=>r.fulfill({json:{key:''}}))
  await page.route('**/traffic?zone=*',async r=>{
    zones.push(new URL(r.request().url()).search)
    await r.fulfill({json:{at:Date.now(),count:1,items:[{road:'봄길',speed:23,time:'2026-12-01 10:00',link:'1'}]}})
  })
  await page.exposeFunction('placeReply',async(name:string,current:number)=>{
    terms.push(name)
    if(reply)return reply(name,current)
    if(name==='지연역')await later
    const items=names.map((road,i)=>({title:name,point:i?{x:129.076,y:35.18}:{x:126.98,y:37.565},address:{road,parcel:'가상동 '+(i+1)}}))
    if(name==='단일역')items.pop()
    return name==='없는역'?{status:'NOT_FOUND'}:{status:'OK',result:{items}}
  })
  await page.addInitScript(()=>{
    // 타 출처 스크립트를 만들지 않고 격리 프레임의 응답과 지연만 재현한다.
    const descriptor=Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype,'srcdoc')!
    Object.defineProperty(HTMLIFrameElement.prototype,'srcdoc',{...descriptor,set(html:string){
      const src=html.match(/src="([^"]+)"/)?.[1]
      if(!src||!src.includes('/req/'))return descriptor.set!.call(this,html)
      const url=new URL(src.replaceAll('&amp;','&'))
      if(url.pathname!=='/req/search')throw Error('장소 외의 조회 요청')
      const reply=(window as any).placeReply(url.searchParams.get('query'),Number(url.searchParams.get('page')))
      this.onload=async()=>{
        const target=this.contentWindow
        const response=await reply
        // 운영 CSP에서 임의 인라인 스크립트가 차단되므로 격리 프레임이 보내는 이벤트만 재현한다.
        if(this.isConnected&&target)window.dispatchEvent(new MessageEvent('message',{data:{response},origin:'null',source:target}))
      }
      descriptor.set!.call(this,'<!doctype html>')
    }})
  })
  await page.route('https://*.vworld.kr/**',async r=>{ await r.fulfill({headers:{'Access-Control-Allow-Origin':'*'},contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')})
  })
  page.on('request',req=>{
    const u=new URL(req.url())
    if(u.port==='18762'||/가온로|새봄로|129\.076|126\.98[,& ]|직선거리/.test(decodeURI(u.search)+(req.postData()||'')))leaks.push(req.method())
  })
  await page.goto('./')
  await button(page,'하이브리드').click()
  await page.getByLabel('인증키',{exact:true}).fill(crypto.randomUUID())
  await button(page,'적용').click()
  if(chat)await page.getByRole('button',{name:/AI 브리핑/}).click()
  const q=page.getByLabel('공간분석 질문',{exact:true})
  const ask=async(s:string)=>{await q.fill(s);await q.press('Enter')}
  const dialog=pick(page)
  const confirm=dialog.getByRole('button',{name:'이 장소 사용'})
  const choose=async(i:number)=>{
    await dialog.getByRole('button',{name:new RegExp(names[i])}).click()
    await confirm.click()
  }
  const last=page.locator('.conversation article').last()
  return {q,terms,zones,leaks,ask,dialog,confirm,choose,last,release:()=>deliver()}
}

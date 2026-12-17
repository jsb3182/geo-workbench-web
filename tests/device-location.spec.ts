import {test,expect,type Page} from '@playwright/test'
import {readFileSync} from 'node:fs'

const point={longitude:127.042619,latitude:37.519873,accuracy:28}
const button=(page:Page,name='내 위치 조회')=>page.getByRole('button',{name,exact:true})
const box=(page:Page)=>page.getByRole('region',{name:'내 위치 정보'})

test('위치 권한은 같은 출처만 사용하고 검색과 3D 프레임은 직접 요청할 수 없다',()=>{
  const headers=readFileSync('public/_headers','utf8')
  expect(headers.match(/geolocation=[^,\r\n]*/g)).toEqual(['geolocation=(self)'])
  for(const name of ['src/api/vworld.ts','src/features/map/globe.ts']){
    expect(readFileSync(name,'utf8')).toContain("geolocation 'none'")
  }
})

test('버튼을 눌러 한 번만 이동하고 가상 위치와 허용 오차를 표시한 뒤 지울 수 있다',async({context,page,baseURL})=>{
  await context.setGeolocation(point)
  await context.grantPermissions(['geolocation'],{origin:new URL(baseURL!).origin})
  const sent:string[]=[]
  page.on('request',r=>{
    if(/127\.042619|37\.519873/.test(decodeURI(r.url())+(r.postData()||'')))sent.push(r.method())
  })
  await page.goto('./')
  await button(page,'예제').click()
  await expect(page.locator('.map')).toHaveAttribute('data-ready','true')
  const dot=page.locator('.device-position')
  await expect(dot).toHaveCount(0)
  await button(page).click()
  await expect(box(page)).toContainText('37.519873')
  await expect(box(page)).toContainText('127.042619')
  await expect(box(page)).toContainText('28 m')
  await expect(dot).toHaveCount(1)
  await expect(dot).toBeInViewport()
  const center=()=>page.evaluate(()=>{
    const m=document.querySelector('.map')!.getBoundingClientRect()
    const d=document.querySelector('.device-position')!.getBoundingClientRect()
    return Math.hypot(m.x+m.width/2-d.x-d.width/2,m.y+m.height/2-d.y-d.height/2)
  })
  await expect.poll(center).toBeLessThan(2)
  await button(page,'예제 위치로').click()
  await expect.poll(center).toBeGreaterThan(50)
  await button(page,'내 위치로 이동').click()
  await expect.poll(center).toBeLessThan(2)
  await context.setGeolocation({...point,latitude:37.545678})
  await button(page,'다시 조회').click()
  await expect(box(page)).toContainText('37.545678')
  await expect(dot).toHaveCount(1)
  await button(page,'작업 패널 열기 또는 닫기').click()
  await page.setViewportSize({width:320,height:660})
  await expect(box(page)).toBeInViewport({ratio:1})
  expect(await box(page).evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThan(2)
  for(const mode of ['2D','3D']){
    await button(page,mode).click()
    await expect(box(page)).toBeInViewport({ratio:1})
    await expect.poll(async()=>{const info=await box(page).boundingBox(),pin=await dot.boundingBox()
      return !!(info&&pin&&info.y+info.height<pin.y)
    }).toBeTruthy()
  }
  await button(page,'내 위치 정보 접기').click()
  await expect(box(page)).toHaveCount(0)
  await button(page,'내 위치로 이동').click()
  await button(page,'내 위치 지우기').click()
  await expect(dot).toHaveCount(0)
  await expect(box(page)).toHaveCount(0)
  expect(sent).toEqual([])
  expect(await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage,location.href]))).not.toMatch(/37\.519873|37\.545678|127\.042619/)
})

test('권한 거부·시간 초과·오류·잘못된 좌표는 안내하고 기존 지도를 보존한다',async({page})=>{
  await page.addInitScript(()=>{
    let count=0
    Object.defineProperty(navigator,'geolocation',{value:{
      getCurrentPosition(ok:Function,fail:Function){
        count++
        if(count<4)fail({code:count,message:'private-marker'})
        else ok({coords:{latitude:180,longitude:NaN,accuracy:-1},timestamp:Date.now()})
      }
    }})
  })
  await page.goto('./')
  await button(page,'예제').click()
  await button(page).click()
  for(const [i,word] of ['권한','확인할 수 없','시간','올바르지'].entries()){
    if(i)await button(page,'다시 조회').click()
    await expect(box(page)).toContainText(word)
    await expect(box(page)).not.toContainText('private-marker')
    await expect(page.locator('.device-position')).toHaveCount(0)
  }
  await button(page,'위치 안내 닫기').click()
  await button(page,'확대').click()
  await expect(box(page)).toHaveCount(0)
})

test('조회 전에는 위치에 접근하지 않고 취소 후 늦게 도착한 값도 버린다',async({page})=>{
  await page.addInitScript(()=>{
    const w=window as any
    w.calls=[]
    Object.defineProperty(navigator,'geolocation',{value:{
      getCurrentPosition(ok:Function,_fail:Function,opts:PositionOptions){w.calls.push({ok,opts})},
      watchPosition(){w.calls.push({continuous:true})}
    }})
  })
  await page.goto('./')
  await button(page,'예제').click()
  const calls=()=>page.evaluate(()=>(window as any).calls.length)
  expect(await calls()).toBe(0)
  await button(page).click()
  await expect(button(page)).toBeDisabled()
  expect(await calls()).toBe(1)
  await button(page,'위치 조회 취소').click()
  await button(page).click()
  await page.evaluate(p=>{
    const w=window as any
    w.calls[1].ok({coords:p,timestamp:Date.now()})
    w.calls[0].ok({coords:{...p,longitude:128.123456},timestamp:Date.now()})
  },point)
  await expect(box(page)).toContainText('127.042619')
  await expect(box(page)).not.toContainText('128.123456')
  expect(await calls()).toBe(2)
  await page.reload()
  await expect(page.locator('.device-position')).toHaveCount(0)
  expect(await calls()).toBe(0)
})

test('공간분석 질문은 내 위치를 먼저 확인한 후에만 조회한다',async({page})=>{
  await page.setViewportSize({width:390,height:844})
  await page.addInitScript(p=>{
    const w=window as any
    w.calls=0
    Object.defineProperty(navigator,'geolocation',{value:{
      getCurrentPosition(ok:Function){w.calls++;ok({coords:p,timestamp:Date.now()})}
    }})
  },point)
  await page.goto('./#chat')
  const q=page.getByLabel('공간분석 질문',{exact:true})
  const ask=async(s:string)=>{await q.fill(s);await q.press('Enter')}
  await ask('내 위치에서 용산역까지 직선거리')
  await expect(page.locator('.conversation')).toContainText('내 위치')
  await expect(button(page,'내 위치 확인')).toHaveCount(0)
  await ask('지금 내 위치 어디야?')
  await expect(button(page,'내 위치 확인')).toBeVisible()
  expect(await page.evaluate(()=>(window as any).calls)).toBe(0)
  await button(page,'내 위치 확인').click()
  await expect(q).not.toBeVisible()
  await expect(box(page)).toContainText('37.519873')
  expect(await page.evaluate(()=>(window as any).calls)).toBe(1)
})

test('기기 위치를 지원하지 않는 브라우저에서는 사용 가능한 방법을 설명한다',async({page})=>{
  await page.addInitScript(()=>Object.defineProperty(navigator,'geolocation',{value:undefined}))
  await page.goto('./')
  await button(page).click()
  await expect(box(page)).toContainText('지원하지 않')
  await expect(page.locator('.device-position')).toHaveCount(0)
})

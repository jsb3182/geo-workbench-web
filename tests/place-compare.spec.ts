import {expect,test,type Page} from '@playwright/test'
import {gzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import {button,fixture} from './placeFixture'

async function setup(page:Page,chat=false){
  const queries:string[]=[]
  const ui=await fixture(page,chat,(query,current)=>{
    queries.push(query+' '+current)
    const start=(current-1)*10,total=query==='단일역'?1:12
    const items=Array.from({length:Math.min(10,total-start)},(_,i)=>{
      const n=start+i+1
      const name=query.replace('서울특별시 ','')
      const id=name==='새봄역'?n+20:n
      return {title:name+' '+n+'번',point:{x:127+id/100,y:36+id/100},
        address:{road:'서울특별시 중구 가온로 '+id}}
    })
    return {status:'OK',page:{current,size:10,total:Math.ceil(total/10)},record:{total},result:{items}}
  })
  const {dialog}=ui
  const action=(name:string)=>dialog.getByRole('button',{name,exact:true})
  const open=async(name='중앙역',force=false)=>{
    await page.getByLabel('장소명').check()
    await page.getByRole('textbox',{name:'장소',exact:true}).fill(name)
    await button(page,force?'장소 비교':'장소 검색').click()
  }
  const next=action('다음 페이지')
  const add=(n:number)=>action(n+'번 관심 장소 담기').click()
  const saved=dialog.getByRole('button',{name:/^관심 장소 비교/})
  const trip=action('두 지점 분석')
  const entries=dialog.getByRole('list',{name:'관심 장소'}).getByRole('listitem')
  const endpoint=(i:number,label:string)=>entries.nth(i-1).getByRole('button',{name:label,exact:true})
  async function collect(){
    await add(1)
    await next.click()
    await expect(dialog).toContainText('가온로 11')
    await add(2)
    await saved.click()
  }
  const review=page.getByRole('region',{name:'공간분석 조건 확인'})
  return {...ui,action,open,queries,next,add,saved,trip,entries,endpoint,collect,review}
}

test('여러 페이지에서 담은 두 지점을 한 지도에서 비교하고 순서를 바꾼 뒤 거리와 역방향을 계산한다',async({page})=>{
  const {open,dialog,collect,entries,endpoint,action,trip,review,last,ask,queries,leaks}=await setup(page)
  await open()
  await collect()
  await expect(entries).toHaveCount(2)
  await expect(dialog.locator('.place-pin')).toHaveCount(2)
  await expect(dialog.locator('.place-pin').first()).toBeInViewport()
  await expect(dialog.locator('.place-pin').last()).toBeInViewport()
  await expect(entries.first()).toContainText('가온로 1')
  await expect(entries.last()).toContainText('가온로 12')
  await expect(trip).toBeDisabled()
  await endpoint(1,'출발지').click()
  await expect(endpoint(1,'도착지')).toBeDisabled()
  await endpoint(2,'도착지').click()
  await action('출발지와 도착지 바꾸기').click()
  await expect(endpoint(2,'출발지')).toHaveAttribute('aria-pressed','true')
  await expect(dialog.locator('.place-pin').last()).toHaveAttribute('data-role','start')
  await expect(dialog.locator('.place-pin').first()).toHaveAttribute('data-role','end')
  await trip.click()
  await expect(dialog).toHaveCount(0)
  await expect(review).toContainText(/가온로 12.*→.*가온로 1\)/)
  await expect(page.locator('.conversation article')).toHaveCount(0)
  await review.getByRole('button',{name:'직선거리',exact:true}).click()
  await expect(last).toContainText('직선거리 약')
  await expect(last).toContainText(/가온로 12.*→.*가온로 1\)/)
  await ask('반대로 직선으로는?')
  await expect(last).toContainText(/가온로 1\).*→.*가온로 12/)
  await ask('거기 좌표')
  await expect(last).toContainText('127.120000')
  expect(queries).toEqual(['중앙역 1','중앙역 2'])
  expect(leaks).toEqual([])
})

test('지역을 바꿔도 중복을 막고 지정한 후보 삭제와 비우기 및 닫기를 구분한다',async({page})=>{
  await page.setViewportSize({width:320,height:660})
  const {open,dialog,add,action,saved,entries,endpoint,trip,next,queries}=await setup(page)
  await button(page,'작업 패널 열기 또는 닫기').click()
  await open()
  await add(1)
  await dialog.getByLabel('시·도',{exact:true}).selectOption('서울특별시')
  await action('지역 검색').click()
  await expect(next).toBeEnabled()
  await expect(action('1번 관심 장소 빼기')).toBeVisible()
  await add(2)
  await add(3)
  await saved.click()
  await expect(entries).toHaveCount(3)
  await endpoint(2,'출발지').click()
  await endpoint(3,'도착지').click()
  await expect(trip).toBeEnabled()
  expect(await dialog.evaluate(d=>d.scrollWidth-d.clientWidth)).toBeLessThan(2)
  await action('2번 관심 장소 빼기').click()
  await expect(trip).toBeDisabled()
  await expect(entries).toHaveCount(2)
  await expect(endpoint(2,'도착지')).toHaveAttribute('aria-pressed','true')
  await action('검색 목록').click()
  await action('초기화').click()
  await saved.click()
  await expect(entries).toHaveCount(2)
  await action('관심 장소 비우기').click()
  await expect(saved).toBeDisabled()
  await add(3)
  await page.keyboard.press('Escape')
  await open()
  await expect(saved).toBeDisabled()
  expect(queries).toEqual(['중앙역 1','서울특별시 중앙역 1','중앙역 1'])
})

test('단일 검색 결과도 비교로 열어 다른 이름을 더하고 검색어를 검증한다',async({page})=>{
  const {open,dialog,add,saved,entries,queries,confirm,leaks}=await setup(page)
  await open('단일역',true)
  await add(1)
  const term=dialog.getByRole('textbox',{name:'장소명',exact:true})
  for(const value of ['<잘못된 입력>','가상역 010-0000-0000',crypto.randomUUID(),'test@example.invalid']){
    await term.fill(value)
    await term.press('Enter')
    await expect(dialog.getByRole('alert')).toBeVisible()
  }
  await expect(confirm).toBeDisabled()
  expect(queries).toEqual(['단일역 1'])
  await term.fill('새봄역')
  await term.press('Enter')
  await expect(dialog).toContainText('가온로 21')
  await add(1)
  await saved.click()
  await expect(entries).toHaveCount(2)
  await expect(entries.first()).toContainText('단일역')
  await expect(entries.last()).toContainText('새봄역')
  expect(queries).toEqual(['단일역 1','새봄역 1'])
  expect(leaks).toEqual([])
})

test('두 지점 도로 분석은 재검색하지 않으며 일방통행 역방향 실패 뒤 직선 비교도 같은 순서다',async({page})=>{
  const {open,collect,endpoint,trip,review,last,queries,leaks,ask}=await setup(page)
  const graph=new Uint32Array([2,1,12701000,12712000,3601000,3612000,0,1,1,1,181000])
  const bytes=gzipSync(Buffer.from(graph.buffer))
  const sha256=createHash('sha256').update(bytes).digest('hex')
  await page.route('**/roads/index.json',r=>r.fulfill({json:{parts:1,size:bytes.length,sha256}}))
  await page.route('**/roads/0.bin?*',r=>r.fulfill({body:bytes}))
  await open()
  await collect()
  await endpoint(1,'출발지').click()
  await endpoint(2,'도착지').click()
  await trip.click()
  await review.getByRole('button',{name:'도로 최단거리'}).click()
  await expect(last).toContainText('도로 최단거리 18.1 km')
  await ask('반대로 차로 가면요?')
  await expect(last).toContainText('직선으로는?')
  await ask('직선으로는?')
  await expect(last).toContainText(/가온로 12.*→.*가온로 1\)/)
  await expect(last).toContainText('직선거리 약')
  expect(queries).toEqual(['중앙역 1','중앙역 2'])
  expect(leaks).toEqual([])
})

test('도로망 로딩 중 취소하면 비교 제목으로 작성 중인 질문을 바꾸지 않는다',async({page})=>{
  const {q,open,collect,endpoint,trip,review}=await setup(page)
  await page.getByRole('button',{name:/AI 브리핑/}).click()
  await q.fill('내가 작성 중인 질문')
  await page.locator('aside').getByRole('button',{name:'닫기',exact:true}).click()
  await page.route('**/roads/index.json',async r=>{
    await page.getByRole('button',{name:'분석 취소'}).waitFor({state:'hidden'}).catch(()=>{})
    await r.abort().catch(()=>{})
  })
  await open()
  await collect()
  await endpoint(1,'출발지').click()
  await endpoint(2,'도착지').click()
  await trip.click()
  const loading=page.waitForRequest('**/roads/index.json')
  await review.getByRole('button',{name:'도로 최단거리'}).click()
  await loading
  await button(page,'분석 취소').click()
  await expect(q).toHaveValue('내가 작성 중인 질문')
})

test('대화에서 비교를 취소하면 이전 경로를 보존하고 새 경로를 확정할 때만 교체한다',async({page})=>{
  const {ask,collect,endpoint,trip,review,last,queries,leaks}=await setup(page,true)
  await ask('서울역에서 용산역까지 직선거리')
  await expect(last).toContainText('2.82 km')
  for(const cancel of [true,false]){
    await ask('중앙역 좌표')
    await collect()
    await endpoint(1,'출발지').click()
    await endpoint(2,'도착지').click()
    await trip.click()
    await expect(review).toContainText('가온로 12')
    await review.getByRole('button',{name:cancel?'취소':'직선거리',exact:true}).click()
    if(!cancel)await expect(last).toContainText('직선거리 약')
    await ask('반대로 직선으로는?')
    await expect(last).toContainText(cancel?/용산역 → 서울역/:/가온로 12.*→.*가온로 1\)/)
  }
  expect(queries).toEqual(['중앙역 1','중앙역 2','중앙역 1','중앙역 2'])
  expect(leaks).toEqual([])
})

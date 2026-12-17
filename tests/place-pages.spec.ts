import {test,expect,type Page} from '@playwright/test'
import {button,fixture} from './placeFixture'

function result(name:string,current:number,total=12){
  const start=(current-1)*10
  const items=Array.from({length:Math.min(10,total-start)},(_,i)=>{
    const n=start+i+1
    const city=n===11?'부산광역시 중구':'서울특별시 중구'
    return {title:name+' '+n+'번',point:{x:127+n/100,y:36+n/100},address:{road:city+' 가온로 '+n}}
  })
  return {status:'OK',page:{current,total:Math.ceil(total/10),size:10},record:{total},result:{items}}
}

async function setup(page:Page,chat=false,respond:(name:string,current:number)=>unknown=result){
  const calls:string[]=[]
  const ui=await fixture(page,chat,(name,current)=>{
    calls.push(name+' '+current)
    return respond(name,current)
  })
  const {dialog}=ui
  const action=(name:string)=>dialog.getByRole('button',{name,exact:true})
  const province=dialog.getByLabel('시·도',{exact:true}),district=dialog.getByLabel('시·군·구',{exact:true})
  if(!chat){
    await page.getByLabel('장소명').check()
    await page.getByRole('textbox',{name:'장소',exact:true}).fill('중앙역')
    await button(page,'장소 검색').click()
  }
  return {...ui,calls,province,district,next:action('다음 페이지'),prev:action('이전 페이지'),
    apply:action('지역 검색'),reset:action('초기화'),rows:dialog.locator('.place'),pins:dialog.locator('.place-pin')}
}

test('단건 검색은 요청한 페이지만 열고 되돌아가면 후보와 지도를 복원한다',async({page})=>{
  const {calls,dialog,next,prev,confirm,rows,pins,leaks}=await setup(page)
  await expect(prev).toBeDisabled()
  await expect(rows).toHaveCount(10)
  await rows.first().click()
  await expect(confirm).toBeEnabled()
  expect(calls).toEqual(['중앙역 1'])
  await next.click()
  await expect(rows).toHaveCount(2)
  await expect(pins).toHaveCount(2)
  await expect(confirm).toBeDisabled()
  await expect(next).toBeDisabled()
  await expect(dialog).toContainText('2 / 2')
  await prev.click()
  await expect(pins).toHaveCount(10)
  await expect(confirm).toBeDisabled()
  await next.click()
  await rows.last().click()
  await expect(pins.last()).toHaveAttribute('aria-pressed','true')
  await confirm.click()
  await expect(page.locator('.result')).toContainText('가온로 12')
  await expect(page.locator('.places button')).toHaveCount(2)
  await expect(page.locator('.places [aria-pressed=true]')).toContainText('가온로 12')
  expect(calls).toEqual(['중앙역 1','중앙역 2'])
  expect(leaks).toEqual([])
})

test('같은 지점이 열 번 반복돼도 다음 페이지의 장소를 확인할 수 있다',async({page})=>{
  const {rows,next,confirm,calls}=await setup(page,false,(name,current)=>{
    const reply=result(name,current,11)
    if(current===1)reply.result.items.fill(reply.result.items[0])
    return reply
  })
  await expect(rows).toHaveCount(1)
  await expect(confirm).toBeDisabled()
  await next.click()
  await expect(rows).toContainText('가온로 11')
  await expect(confirm).toBeDisabled()
  expect(calls).toEqual(['중앙역 1','중앙역 2'])
})

test('320px에서 선택한 지역의 주소만 표시하고 마지막 한 곳도 직접 확정한다',async({page})=>{
  await page.setViewportSize({width:320,height:660})
  const {ask,last,dialog,province,district,rows,pins,calls,next,confirm,reset,leaks}=await setup(page,true)
  await ask('중앙역에서 서울역까지 직선거리')
  await expect(dialog).toBeVisible()
  await rows.first().click()
  await province.selectOption('부산광역시')
  await district.fill('중구')
  await expect(next).toBeDisabled()
  await expect(confirm).toBeDisabled()
  expect(calls).toEqual(['중앙역 1'])
  await district.press('Enter')
  await expect(dialog).toContainText('이 페이지에 선택한 지역')
  await expect(pins).toHaveCount(0)
  await expect(rows).toHaveCount(0)
  await next.click()
  await expect(rows).toHaveCount(1)
  await expect(pins).toHaveCount(1)
  await expect(confirm).toBeDisabled()
  await expect(rows).toContainText('부산광역시 중구')
  expect(await dialog.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2)
  await reset.click()
  await expect(district).toHaveValue('')
  await expect(province).toHaveValue('')
  await expect(rows).toHaveCount(10)
  await province.selectOption('부산광역시')
  await district.fill('중구')
  await district.press('Enter')
  await next.click()
  await rows.first().click()
  await confirm.click()
  await expect(last).toContainText('가온로 11')
  await ask('반대로 직선으로는?')
  await expect(last).toContainText(/서울역.*→.*가온로 11/)
  expect(calls).toEqual(['중앙역 1','부산광역시 중구 중앙역 1','부산광역시 중구 중앙역 2'])
  expect(leaks).toEqual([])
})

test('잘못된 지역·건수 변경·검색 실패는 이전 목록을 유지하고 임의로 확정하지 않는다',async({page})=>{
  const {calls,dialog,district,apply,reset,rows,next,confirm}=await setup(page,false,(name,current)=>
    name.startsWith('중구')?{status:'NOT_FOUND'}:result(name,current,current===1?12:11))
  await rows.first().click()
  await district.fill('중구&key=abc')
  await apply.click()
  await expect(dialog.getByRole('alert')).toContainText('시군구')
  expect(calls).toEqual(['중앙역 1'])
  await district.fill('중구')
  await apply.click()
  await expect(dialog.getByRole('alert')).toContainText('장소를 찾지 못했습니다')
  await expect(confirm).toBeDisabled()
  await reset.click()
  await expect(confirm).toBeDisabled()
  await next.click()
  await expect(dialog.getByRole('alert')).toContainText('건수')
  await expect(rows).toHaveCount(10)
  await expect(page.locator('.result h2')).toHaveCount(0)
  expect(calls).toEqual(['중앙역 1','중구 중앙역 1','중앙역 2'])
})

test('추가 조회 중단과 창 닫기는 지연 응답을 정리하고 이전 분석을 보존한다',async({page})=>{
  let release!:()=>void
  const later=new Promise<void>(done=>{release=done})
  const {ask,q,last,dialog,rows,next,calls}=await setup(page,true,async(name,current)=>{
    if(current===2)await later
    return result(name,current)
  })
  await ask('서울역 좌표')
  await expect(last).toContainText('EPSG:5186')
  await ask('중앙역 좌표')
  await next.click()
  await expect.poll(()=>calls.length).toBe(2)
  await dialog.getByRole('button',{name:'조회 중단'}).click()
  await expect(page.locator('iframe[sandbox]')).toHaveCount(0)
  await expect(rows).toHaveCount(10)
  await next.click()
  await expect.poll(()=>calls.length).toBe(3)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('iframe[sandbox]')).toHaveCount(0)
  await expect(q).toBeFocused()
  release()
  await ask('거기 좌표')
  await expect(last).toContainText('126.970700')
  await expect(dialog).toHaveCount(0)
})

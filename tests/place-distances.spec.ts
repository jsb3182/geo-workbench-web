import {expect,test,type Page} from '@playwright/test'
import {gzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import {setup} from './compareFixture'

// 1→2는 직선거리가 더 짧고 1→3은 도로가 더 짧다. 6은 도로가 멀고 12는 고립된 노드다.
async function comparison(page:Page,slow=false,mobile=false){
  const ui=await setup(page,mobile)
  const {dialog,action,saved,add,endpoint}=ui
  const graph=new Uint32Array([4,2,12701000,12702000,12703000,12712000,
    3601000,3602000,3603000,3612000,0,2,2,2,2,1,2,38000,32000])
  const bytes=gzipSync(Buffer.from(graph.buffer))
  const sha256=createHash('sha256').update(bytes).digest('hex')
  let finish!:()=>void
  const gate=new Promise<void>(done=>{finish=done})
  let loads=0
  await page.route('**/roads/index.json',async r=>{
    loads++
    if(slow&&loads===1)await gate
    await r.fulfill({json:{parts:1,size:bytes.length,sha256}}).catch(()=>{})
  })
  await page.route('**/roads/0.bin?*',r=>r.fulfill({body:bytes}))
  if(mobile)await ui.ask('중앙역 좌표')
  else await ui.open()
  for(const n of [1,2,3,6])await add(n)
  await ui.next.click()
  await expect(dialog).toContainText('가온로 12')
  await add(2)
  await saved.click()
  const show=action('거리 비교표')
  await expect(show).toBeDisabled()
  await endpoint(1,'출발지').click()
  expect(loads).toBe(0)
  await show.click()
  const table=dialog.getByRole('table',{name:'관심 장소 거리 비교표'})
  const results=table.locator('tbody tr')
  await expect(results).toHaveCount(4)
  const order=()=>results.evaluateAll(rows=>rows.map(r=>Number(r.getAttribute('data-number'))))
  return {...ui,table,results,order,show,loads:()=>loads,finish}
}

test('두 페이지 거리표의 직선과 도로 정렬은 독립적이고 미연결 행은 끝에 둔다',async({page})=>{
  const {table,results,order,action,loads,dialog,queries,leaks,endpoint,show}=await comparison(page)
  await expect(results.first()).toContainText('3.8 km')
  await expect(results.nth(1)).toContainText('3.2 km')
  await expect(results.nth(2)).toContainText('1.5 km')
  await expect(results.nth(3)).toContainText('경로')
  expect(await order()).toEqual([2,3,4,5])
  const direct=action('직선거리순 정렬'),road=action('도로 최단거리순 정렬')
  await direct.click()
  expect(await order()).toEqual([5,4,3,2])
  await road.click()
  expect(await order()).toEqual([3,2,4,5])
  await expect(table.locator('th[aria-sort=ascending]')).toContainText('도로')
  await results.first().getByRole('button').click()
  const selected=dialog.locator('.place-pin[data-role=end]')
  await expect(selected).toHaveText('도3')
  await expect(selected).toBeInViewport()
  await expect(dialog.locator('.place-pin[data-role=start]')).toBeInViewport()
  await page.setViewportSize({width:320,height:660})
  await expect.poll(async()=>dialog.locator('.viewport').evaluate(el=>{
    const box=el.getBoundingClientRect()
    return ['start','end'].every(role=>{
      const pin=el.querySelector('[data-role='+role+']')!.getBoundingClientRect()
      return pin.left>=box.left&&pin.right<=box.right&&pin.top>=box.top&&pin.bottom<=box.bottom
    })
  })).toBe(true)
  await page.setViewportSize({width:1200,height:800})
  await road.click()
  expect(await order()).toEqual([2,3,4,5])
  await expect(results.nth(1).getByRole('button')).toHaveAttribute('aria-pressed','true')
  await action('전체 보기').click()
  await dialog.getByRole('button',{name:'지도 후보 2',exact:true}).click()
  await expect(results.first().getByRole('button')).toHaveAttribute('aria-pressed','true')
  await action('도착지로 지정').click()
  await expect(endpoint(2,'도착지')).toHaveAttribute('aria-pressed','true')
  await action('출발지와 도착지 바꾸기').click()
  await show.click()
  await expect(table).toContainText('경로')
  await expect(table).not.toContainText('3.8 km')
  expect(loads()).toBe(1)
  expect(queries).toEqual(['중앙역 1','중앙역 2'])
  expect(leaks).toEqual([])
})

test('모바일에서 도로 계산을 중단해도 직선거리를 비교하고 재시도한 뒤 기존 대화로 돌아온다',async({page})=>{
  await page.setViewportSize({width:320,height:660})
  const {dialog,action,results,table,loads,finish,q}=await comparison(page,true,true)
  await expect.poll(loads).toBe(1)
  await expect(results.first()).toContainText('1.43 km')
  await action('도로 계산 중단').click()
  await expect(table).toContainText('중단')
  await action('도로 다시 계산').click()
  await expect(table).toContainText('3.2 km')
  finish()
  expect(loads()).toBe(2)
  await action('도로 최단거리순 정렬').click()
  await expect(results.first()).toContainText('가온로 3')
  expect(await dialog.evaluate(d=>d.scrollWidth-d.clientWidth)).toBeLessThan(2)
  expect(await table.evaluate(t=>t.scrollWidth-t.parentElement!.clientWidth)).toBeLessThan(2)
  await action('비교 목록').click()
  await expect(dialog.getByRole('list',{name:'관심 장소'}).getByRole('listitem')).toHaveCount(5)
  await page.keyboard.press('Escape')
  await expect(q).toHaveValue('중앙역 좌표')
  await expect(dialog).toHaveCount(0)
})

test('도로망을 읽지 못하면 사유를 안내하고 거리 0으로 표시하지 않는다',async({page})=>{
  const {action,results,table,dialog,finish}=await comparison(page,true)
  await page.route('**/roads/0.bin?*',r=>r.fulfill({body:'invalid'}))
  finish()
  await expect(dialog.getByRole('alert')).toContainText('도로망')
  await expect(table).not.toContainText('0 m')
  await expect(results.first()).toContainText('1.43 km')
  await expect(action('도로 다시 계산')).toBeEnabled()
  await expect(action('도로 최단거리순 정렬')).toBeDisabled()
  await action('비교 목록').click()
  await expect(table).toHaveCount(0)
})

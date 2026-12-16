import {test,expect} from '@playwright/test'

test('게시판에서 회차별 변화를 찾아 읽고 닫으면 작업 중인 검수 화면에 복귀한다',async({page})=>{
  const errors:string[]=[]
  page.on('pageerror',e=>errors.push(e.name))
  await page.goto('./#snap')
  await page.getByRole('button',{name:'경계 검수 예제'}).click()
  const selected=page.locator('.issue').first()
  await selected.click()
  const trigger=page.getByRole('button',{name:'게시판',exact:true})
  const board=page.getByRole('dialog',{name:'게시판'})
  await trigger.press('Enter')
  await expect(board).toBeVisible()
  await board.getByRole('searchbox').fill('회차별')
  await board.getByRole('button',{name:/회차별 변화/}).click()
  await expect(board.getByRole('heading',{name:/회차별 변화/})).toBeFocused()
  await expect(board).toContainText('확인 필요')
  await board.getByRole('button',{name:'목록으로'}).click()
  await expect(board.getByRole('searchbox')).toHaveValue('회차별')
  await board.getByRole('searchbox').fill('결과가 없어야 하는 예시')
  await expect(board).toContainText('검색 결과가 없습니다')
  await board.getByRole('button',{name:'검색 초기화'}).click()
  await expect(board.getByRole('searchbox')).toHaveValue('')
  await page.keyboard.press('Escape')
  await expect(board).not.toBeVisible()
  await expect(trigger).toBeFocused()
  await expect(page).toHaveURL(url=>url.hash==='#snap')
  await expect(selected).toBeVisible()
  expect(errors).toEqual([])
})

test('게시판 직접 열기와 작업실 메뉴는 작은 화면에서도 겹치거나 가로로 넘치지 않는다',async({page})=>{
  await page.setViewportSize({width:320,height:730})
  await page.goto('./#board')
  const board=page.getByRole('dialog',{name:'게시판'})
  await expect(board).toBeVisible()
  for(const width of [320,375,390,768,821,960,1024,1051,1221,1440]){
    await page.setViewportSize({width,height:780})
    expect(await board.evaluate(el=>el.scrollWidth-el.clientWidth),String(width)).toBeLessThan(2)
    expect(await page.locator('header').evaluate(el=>{
      const box=el.getBoundingClientRect()
      return [...el.querySelectorAll('button,.brand')].filter(b=>b.clientWidth).every(b=>{
        const r=b.getBoundingClientRect()
        return r.right<=box.right+1&&r.left>=0&&r.bottom<=box.bottom+1&&r.top>=box.top-1
      })
    }),String(width)).toBe(true)
  }
  await board.getByRole('button',{name:'게시판 닫기'}).click()
  await expect(board).not.toBeVisible()
  await expect(page).toHaveURL(url=>url.hash==='')
  const trigger=page.getByRole('button',{name:'게시판',exact:true})
  await expect(trigger).toBeFocused()
  await page.goto('./#board')
  await expect(board).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL(url=>url.hash==='')
  await expect(trigger).toBeFocused()
})

test('질문과 제안은 텍스트로만 읽고 검색어와 작업 자료는 보내지 않는다',async({page,baseURL})=>{
  if(new URL(baseURL!).hostname==='jsb3182.github.io'){
    await page.goto('./#board')
    await expect(page.getByRole('dialog',{name:'게시판'})).toContainText('GitHub에서 확인하세요')
    return
  }
  const calls:string[]=[]
  const title='<img src=x> 필지 제안'
  await page.route('**/board-feed*',async route=>{
    const req=route.request()
    calls.push(req.url())
    expect(req.method()).toBe('GET')
    expect(req.headers()['x-map-client']).toBe('geo-workbench')
    await route.fulfill({json:{items:[{number:7,title,updated:'2026-12-16',body:'<script>나의 예시</script>',comments:2,state:'open'}]}})
  })
  await page.goto('./#board')
  const board=page.getByRole('dialog',{name:'게시판'})
  await board.getByRole('button',{name:'질문·제안',exact:true}).click()
  await board.getByRole('searchbox').fill('나의 예시')
  await board.getByRole('button',{name:/필지 제안/}).click()
  await expect(board.locator('img,script,iframe')).toHaveCount(0)
  await expect(board).toContainText('<script>나의 예시</script>')
  const link=board.getByRole('link',{name:/원문과 댓글 2개/})
  await expect(link).toHaveAttribute('href','https://github.com/jsb3182/gis_search_retry_2/issues/7')
  await expect(link).toHaveAttribute('rel','noopener noreferrer')
  expect(calls).toEqual([new URL('/board-feed',baseURL).href])
})

test('잘못된 게시글이 오면 공지와 공식 링크만 유지한다',async({page})=>{
  await page.route('**/board-feed',route=>route.fulfill({json:{items:[{number:'../other',title:'잘못된 링크'}]}}))
  await page.goto('./#board')
  const board=page.getByRole('dialog',{name:'게시판'})
  await expect(board).toContainText('GitHub에서 확인하세요')
  await expect(board).not.toContainText('잘못된 링크')
  await expect(board.getByRole('button',{name:/회차별 변화/})).toBeVisible()
  await expect(board.getByRole('link',{name:'GitHub 글쓰기'})).toHaveAttribute('href','https://github.com/jsb3182/gis_search_retry_2/issues/new?template=feedback.md')
})

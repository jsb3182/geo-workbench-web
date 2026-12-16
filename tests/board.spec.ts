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

const notice={id:1,title:'회차별 변화 확인',body:'지속·재발·신규·해결·확인 필요',updated:'2026-12-16',kind:'notice',mine:false,version:1}
const post={...notice,id:2,kind:'post',title:'<img src=x> 필지 제안',body:'<script>나의 예시</script>'}

test('질문과 제안은 텍스트로만 읽고 방문자 검색어는 전송하지 않는다',async({page,baseURL})=>{
  const calls:string[]=[]
  await page.route('**/board-feed*',async route=>{
    const req=route.request()
    calls.push(req.url())
    expect(req.method()).toBe('GET')
    expect(req.headers()['x-map-client']).toBe('geo-workbench')
    await route.fulfill({json:{items:[notice,post],admin:false}})
  })
  await page.goto('./#board')
  const board=page.getByRole('dialog',{name:'게시판'})
  if(new URL(baseURL!).hostname==='jsb3182.github.io'){
    await expect(board.getByRole('button',{name:'글쓰기'})).toBeDisabled()
    expect(calls).toHaveLength(0)
    return
  }
  await board.getByRole('button',{name:'질문·제안',exact:true}).click()
  await board.getByRole('searchbox').fill('나의 예시')
  await board.getByRole('button',{name:/필지 제안/}).click()
  await expect(board.locator('img,script,iframe')).toHaveCount(0)
  await expect(board).toContainText('<script>나의 예시</script>')
  await expect(board.getByRole('button',{name:'수정',exact:true})).toHaveCount(0)
  expect(calls).toEqual([new URL('/board-feed',baseURL).href])
})

test('잘못된 게시글이 오면 안내 공지만 유지하고 글쓰기를 막는다',async({page})=>{
  await page.route('**/board-feed',route=>route.fulfill({json:{items:[{id:'../other',title:'잘못된 링크'}],admin:true}}))
  await page.goto('./#board')
  const board=page.getByRole('dialog',{name:'게시판'})
  await expect(board).toContainText('안내 공지')
  await expect(board).not.toContainText('잘못된 링크')
  await expect(board.getByRole('button',{name:/회차별 변화/})).toBeVisible()
  await expect(board.getByRole('button',{name:'글쓰기'})).toBeDisabled()
})

test('운영 연결 전에는 오류 없이 안내 공지만 표시하고 글을 받지 않는다',async({page})=>{
  await page.route('**/board-feed',route=>route.fulfill({json:{readonly:true}}))
  await page.goto('./#board')
  const board=page.getByRole('dialog',{name:'게시판'})
  await expect(board).toContainText('지금은 안내 공지만')
  await expect(board.getByRole('button',{name:'글쓰기'})).toBeDisabled()
  await board.getByRole('button',{name:/교통 지도/}).click()
  await expect(board).toContainText('한국 시간')
})

for(const admin of [false,true]){
  test((admin?'운영자 공지':'내 질문')+' 작성·수정과 동시 편집 충돌 시 입력 보존',async({page,baseURL})=>{
    await page.setViewportSize({width:admin?1280:320,height:740})
    const kind=admin?'notice':'post'
    const calls:unknown[]=[]
    await page.route('**/board-feed*',async route=>{
      const req=route.request()
      if(req.method()==='GET')return route.fulfill({json:{admin,items:[notice,post]}})
      const draft=req.postDataJSON()
      calls.push(draft)
      if(calls.length===2)return route.fulfill({status:409,json:{}})
      return route.fulfill({json:{...post,...draft,id:9,version:calls.length===1?1:2,mine:true}})
    })
    await page.goto('./#board')
    const board=page.getByRole('dialog',{name:'게시판'})
    const button=(name:string)=>board.getByRole('button',{name,exact:true})
    if(new URL(baseURL!).hostname==='jsb3182.github.io'){
      await expect(button('글쓰기')).toBeDisabled()
      await expect(button('다시 불러오기')).toBeVisible()
      return
    }
    await button('글쓰기').click()
    const title=board.getByRole('textbox',{name:'제목',exact:true})
    const body=board.getByRole('textbox',{name:'본문',exact:true})
    const check=board.getByRole('checkbox',{name:'공지사항으로 등록'})
    if(admin)await check.check()
    else await expect(check).toHaveCount(0)
    await title.fill('   ')
    await body.fill('예시 질문')
    await expect(button('등록')).toBeDisabled()
    await title.fill('사용 방법')
    await button('등록').click()
    await expect(board.getByRole('heading',{name:'사용 방법'})).toBeFocused()
    expect(calls).toEqual([{title:'사용 방법',body:'예시 질문',kind}])
    await button('수정').click()
    await body.fill('고친 예시')
    await button('수정 저장').click()
    await expect(board.getByRole('alert')).toContainText('이미 수정')
    await expect(body).toHaveValue('고친 예시')
    await button('수정 저장').click()
    await expect(board.getByRole('heading',{name:'사용 방법'})).toBeFocused()
    await expect(board).toContainText('고친 예시')
    expect(calls[2]).toEqual({id:9,version:1,title:'사용 방법',body:'고친 예시',kind})
  })
}

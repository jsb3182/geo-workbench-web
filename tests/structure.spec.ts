import {test,expect} from '@playwright/test'
import {readFileSync,readdirSync} from 'node:fs'
import {resolve,relative,sep} from 'node:path'
import {requestLocal} from '../src/api/local'

test('설치판 요청은 허용한 로컬 작업만 보내고 취소와 인증 격리를 유지한다',async()=>{
  const calls:Request[]=[]
  const http:typeof fetch=async(url,init)=>{
    calls.push(new Request(url,init))
    return new Response('{}')
  }
  const controller=new AbortController()
  const task={path:'/ktdb-info',signal:controller.signal} as const
  expect(()=>requestLocal({...task,path:'/other' as typeof task.path},http)).toThrow('지원하지 않는 작업')
  expect(calls).toHaveLength(0)
  await requestLocal(task,http)
  expect(calls[0].url).toBe('http://127.0.0.1:18762/ktdb-info')
  expect(calls[0].method).toBe('POST')
  expect(await calls[0].json()).toEqual({})
  expect(calls[0].credentials).toBe('omit')
  expect(calls[0].redirect).toBe('error')
  expect(calls[0].cache).toBe('no-store')
  expect(calls[0].referrerPolicy).toBe('no-referrer')
  controller.abort()
  expect(calls[0].signal.aborted).toBe(true)
})

test('화면은 스타일과 서버 접속을 직접 구현하지 않고 전용 파일을 참조한다',()=>{
  const files=readdirSync('src',{recursive:true,encoding:'utf8'}).map(f=>f.replaceAll('\\','/'))
  const views=files.filter(f=>f.endsWith('.vue'))
  expect(views).toContain('shell/WorkbenchHeader.vue')
  expect(views).toContain('shell/StatusBar.vue')
  for(const file of views){
    const source=readFileSync('src/'+file,'utf8')
    expect(source,file).not.toMatch(/\bfetch\s*\(|127\.0\.0\.1:18762/)
    for(const style of source.matchAll(/<style\b([^>]*)>([\s\S]*?)<\/style>/g)){
      expect(style[2].trim(),file).toBe('')
      expect(style[1],file).toContain('scoped')
      const path=style[1].match(/src="([^"]+)"/)?.[1]
      const folder=resolve('src',file,'..')
      expect(relative(resolve('src/design'),resolve(folder,path??'')).split(sep)[0],file).toBe('components')
      expect(readFileSync(resolve(folder,path!),'utf8').trim().length).toBeGreaterThan(0)
    }
  }
})

test('작업실의 공통 디자인 값과 도구 선택 상태를 유지한다',async({page})=>{
  await page.setViewportSize({width:1360,height:920})
  await page.goto('./#snap')
  const active=page.getByRole('button',{name:'스냅 검수',exact:true})
  await expect(active).toHaveAttribute('aria-pressed','true')
  await expect(page.locator('.tabs [aria-pressed=true]')).toHaveCount(1)
  await expect(page.locator('.side')).toHaveCSS('width','320px')
  await expect(page.locator('header')).toHaveCSS('height','56px')
  await expect(page.locator('footer')).toHaveCSS('height','28px')
  await expect(active).toHaveCSS('color','rgb(11, 80, 208)')
  await expect(active).toHaveCSS('background-color','rgb(237, 244, 255)')
  await expect(page.locator('.side')).toHaveCSS('background-color','rgb(255, 255, 255)')
  await expect(page.locator('main')).toHaveAttribute('aria-label','공간정보 작업실')
  const tool=page.locator('.tabs button').first()
  await tool.focus()
  await page.keyboard.press('Enter')
  await expect(tool).toHaveAttribute('aria-pressed','true')
  await expect(active).toHaveAttribute('aria-pressed','false')
  await expect(tool).toHaveCSS('outline-style','solid')
})

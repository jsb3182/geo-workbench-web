import {test,expect} from '@playwright/test'
import {readFile} from 'node:fs/promises'

test('공개판에서 합성 주소 101건을 브라우저 안에서 일괄 변환하고 CSV를 내려받는다',async({page})=>{
  test.skip(process.env.TEST_DEMO!=='1','공개 예제 빌드 전용 검사')
  await page.goto('./')
  await expect(page.locator('[data-ready="true"]')).toBeVisible()
  await page.getByRole('button',{name:'예제',exact:true}).click()
  await expect(page.locator('.legend')).toBeVisible()
  const origin=new URL(page.url()).origin
  const sent:string[]=[]
  page.on('request',req=>{
    const url=new URL(req.url())
    if(url.protocol==='blob:'||url.protocol==='data:')return
    if(req.method()!=='GET'||url.origin!==origin||url.search||url.pathname.includes('/api/')){
      sent.push(req.method())
    }
  })
  await page.getByRole('button',{name:'파일 일괄',exact:true}).click()
  const rows=Array.from({length:100},(_,i)=>'수림동 4-'+(i%3+1)+',예제'+i)
  const csv=['주소,이름',...rows,'가상동 99,미일치'].join('\n')
  await page.locator('input[type=file]').first().setInputFiles({
    name:'sample.csv',mimeType:'text/csv',buffer:Buffer.from(csv)
  })
  await expect(page.getByLabel('주소 열')).toHaveValue('주소')
  await page.getByRole('button',{name:'일괄 지오코딩',exact:true}).click()
  await expect(page.getByText('101 / 101건 처리, 성공 99%, 실패 1건')).toBeVisible()
  await page.getByLabel('파일 형식').selectOption('csv')
  const waiting=page.waitForEvent('download')
  await page.getByRole('button',{name:'다운로드',exact:true}).click()
  const file=await waiting
  expect(file.suggestedFilename()).toMatch(/\.csv$/)
  const result=await readFile(await file.path(),'utf8')
  expect(result.startsWith('\uFEFF')).toBe(true)
  expect(result.trim().split(/\r?\n/)).toHaveLength(101)
  expect(result).toContain('수림동 4-3')
  expect(result).not.toContain('가상동 99')
  expect(sent).toEqual([])
})

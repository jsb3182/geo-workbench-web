import {test,expect} from '@playwright/test'

test('예제의 입체 건물과 평면 전환, 작은 화면에서의 지도 도구',async({page})=>{
  await page.goto('./')
  await page.getByRole('button',{name:'필지 추출 예제'}).click()
  const map=page.locator('.map')
  await expect(map).toHaveAttribute('data-ready','true')
  const mode=(name:string)=>page.getByRole('button',{name,exact:true})
  await mode('3D').click()
  await expect(mode('3D')).toHaveAttribute('aria-pressed','true')
  await expect(map).toHaveAttribute('data-view','입체 예제')
  await expect(page.getByRole('button',{name:'건물',exact:true})).toHaveAttribute('aria-pressed','true')
  await mode('건물').click()
  await expect(mode('건물')).toHaveAttribute('aria-pressed','false')
  await mode('2D').click()
  await expect(map).toHaveAttribute('data-view','평면')
  await expect(page.getByText('3개 필지 선택')).toBeVisible()
  await page.getByRole('button',{name:'작업 패널 열기 또는 닫기'}).click()
  for(const width of [1440,1024,768,390,320]){
    await page.setViewportSize({width,height:790})
    for(const label of ['3D','하이브리드']){
      const box=await mode(label).boundingBox()
      expect(box).toBeTruthy()
      expect(box!.x).toBeGreaterThanOrEqual(0)
      expect(box!.x+box!.width).toBeLessThanOrEqual(width)
      await mode(label).click({trial:true})
    }
  }
})

test('개인 키 입력을 취소해도 지도와 선택이 유지된다',async({page})=>{
  await page.goto('./')
  await page.getByRole('button',{name:'필지 추출 예제'}).click()
  await page.getByRole('button',{name:'브이월드 키 설정'}).click()
  await page.getByLabel('인증키',{exact:true}).fill('invalid')
  await page.getByRole('button',{name:'적용',exact:true}).click()
  await expect(page.getByText(/인증키 형식/)).toBeVisible()
  await page.getByRole('button',{name:'설정 닫기'}).click()
  await expect(page.getByText('3개 필지 선택')).toBeVisible()
})

test('브이월드 3D 초기화가 실패하면 같은 지도에서 2D로 복구한다',async({page})=>{
  test.skip(process.env.TEST_DEMO!=='1','정적 배포판 복구 검사')
  await page.route('https://map.vworld.kr/**',route=>route.abort())
  await page.route('https://api.vworld.kr/**',route=>route.abort())
  await page.route('**/map-config',route=>route.fulfill({json:{key:''}}))
  await page.goto('./')
  await page.getByRole('button',{name:'하이브리드',exact:true}).click()
  await page.getByLabel('인증키',{exact:true}).fill(crypto.randomUUID())
  await page.getByRole('button',{name:'적용',exact:true}).click()
  await page.getByRole('button',{name:'3D',exact:true}).click()
  await expect(page.getByRole('button',{name:'2D',exact:true})).toHaveAttribute('aria-pressed','true')
  await expect(page.getByRole('button',{name:'하이브리드',exact:true})).toHaveAttribute('aria-pressed','true')
  await expect(page.locator('iframe.vworld')).toHaveCount(0)
  await expect(page.locator('.map')).toHaveAttribute('data-view','평면')
})

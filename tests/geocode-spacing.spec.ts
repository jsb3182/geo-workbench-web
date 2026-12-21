import {test,expect} from '@playwright/test'
test('주소 검색과 거리표 엑셀 검수 사이에 여백이 있고 포커스가 보인다',async({page})=>{
  await page.goto('./#geocoding')
  const b=(name:string)=>page.locator('.side').getByRole('button',{name,exact:true})
  const search=b('주소 검색'),check=b('거리표 엑셀 검수')
  for(const width of [1360,390,320]){
    await page.setViewportSize({width,height:800})
    await expect(search).toBeVisible()
    await expect(check).toBeVisible()
    const a=(await search.boundingBox())!,c=(await check.boundingBox())!
    const distance=Math.round(c.y-a.y-a.height)
    console.log(width,distance)
    expect(distance).toBeGreaterThanOrEqual(12)
    expect(distance).toBeLessThanOrEqual(24)
    expect(a.height).toBeGreaterThanOrEqual(44)
    expect(c.height).toBeGreaterThanOrEqual(44)
    await search.focus()
    await page.keyboard.press('Tab')
    await expect(check).toBeFocused()
    expect(await check.evaluate(el=>getComputedStyle(el).outlineStyle)).not.toBe('none')
    expect(await page.locator('.side .scroll').evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1)
  }
})

import {test,expect} from '@playwright/test'

const canonical='https://geo-workbench-33r.pages.dev/'
test.use({javaScriptEnabled:false})

test('자바스크립트 없이도 한국어 서비스 안내와 대표 주소를 읽을 수 있다',async({page})=>{
  const response=await page.goto('./')
  expect(response?.ok()).toBe(true)
  await expect(page.locator('html')).toHaveAttribute('lang','ko')
  await expect(page).toHaveTitle(/지오 워크벤치.*geo-workbench.*공간정보 작업실/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href',canonical)
  await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content',canonical)
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content',await page.title())
  const description=await page.locator('meta[name="description"]').getAttribute('content')
  expect(description).toContain('GeoPackage')
  await expect(page.locator('meta[property="og:description"]')).toHaveAttribute('content',description!)
  const site=JSON.parse((await page.locator('script[type="application/ld+json"]').textContent())!)
  expect(site).toMatchObject({'@type':'WebSite',name:'지오 워크벤치',url:canonical})
  expect(site.alternateName).toContain('geo-workbench')
  const body=page.locator('#app')
  await expect(body.getByRole('heading',{level:1})).toBeVisible()
  for(const phrase of ['도로명','지번','브이월드','2D','3D','SHP','GeoPackage','스냅 검수','자바스크립트'])
    await expect(body).toContainText(phrase,{useInnerText:true})
})

test('공개 색인 안내가 내부 경로를 제외하고 대표 사이트맵을 가리킨다',async({request})=>{
  const robots=await request.get('./robots.txt')
  expect(robots.ok()).toBe(true)
  const rules=await robots.text()
  expect(rules).toContain('User-agent: *')
  for(const path of ['/map-config','/api/','/vworld.html'])expect(rules).toContain('Disallow: '+path)
  expect(rules).toContain('Sitemap: '+canonical+'sitemap.xml')
  const sitemap=await request.get('./sitemap.xml')
  expect(sitemap.ok()).toBe(true)
  const xml=await sitemap.text()
  expect(xml).toContain('http://www.sitemaps.org/schemas/sitemap/0.9')
  expect(xml.match(/<loc>[^<]*<\/loc>/g)).toEqual(['<loc>'+canonical+'</loc>'])
})

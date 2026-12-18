import {test,expect} from '@playwright/test'

const canonical='https://geo-workbench-33r.pages.dev/'
const guides=[
  ['geocoding','주소 지오코딩','역지오코딩','geocoding','주소와 좌표 찾기'],
  ['coordinates','좌표 변환','EPSG:5186','coordinates','주소와 좌표 찾기'],
  ['gis-data','GIS 데이터 추출','연속지적도','extract','브이월드 데이터 추출'],
  ['chat','AI 챗봇','최단거리','chat','AI 공간분석'],
  ['excel-geocoding','엑셀 주소 변환','일괄 지오코딩','batch','주소와 좌표 찾기'],
  ['distance-review','거리표 검수','교차 검수','geocoding','주소와 좌표 찾기'],
  ['creator','제작자 소개','정성범','snap','국소 스냅 검수'],
  ['about','제작자와 출처','GitHub','chat','AI 공간분석'],
  ['spatial-analysis','공간분석','스냅 검수','snap','국소 스냅 검수']
]

test.describe('검색 로봇과 스크립트를 끈 방문자',()=>{
  test.use({javaScriptEnabled:false})

  test('작업실과 모든 사용법에 고유한 제목, 설명, 대표 주소와 일반 링크가 있다',async({page,request})=>{
    const seen=new Set<string>()
    const icon=await request.get('./favicon.svg')
    expect(icon.status()).toBe(200)
    expect(icon.headers()['content-type']).toMatch(/^image\/svg\+xml\b/i)
    for(const [slug,title,keyword,tool] of [['','지오 워크벤치','공간정보',''],...guides]){
      const path=slug?'guides/'+slug+'/':''
      const response=await page.goto('./'+path)
      expect(response?.status()).toBe(200)
      // GitHub Pages의 저장소 경로와 운영 도메인 양쪽에서 같은 아이콘을 사용한다.
      await expect(page.locator('link[rel="icon"]')).toHaveAttribute('href',slug?'../../favicon.svg':'./favicon.svg')
      expect(response?.headers()['x-robots-tag']||'').not.toMatch(/noindex/i)
      await expect(page.locator('html')).toHaveAttribute('lang','ko')
      await expect(page.locator('meta[name=robots][content*="noindex" i]')).toHaveCount(0)
      const heading=page.getByRole('heading',{level:1})
      await expect(heading).toBeVisible()
      await expect(heading).toContainText(title)
      await expect(page.locator('body')).toContainText(keyword,{useInnerText:true})
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href',canonical+path)
      await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content',canonical+path)
      const description=await page.locator('meta[name="description"]').getAttribute('content')
      expect(description).toContain(keyword)
      expect(await page.title()).toContain(title)
      for(const [name,value] of [['title',await page.title()],['description',description!]]){
        expect(seen.has(value)).toBe(false)
        seen.add(value)
        await expect(page.locator('meta[property="og:'+name+'"]')).toHaveAttribute('content',value)
      }
      if(slug){
        await expect(page.locator('main a[href="../../#'+tool+'"]')).toBeVisible()
        await expect(page.locator('nav a[aria-current=page]')).toContainText(title)
        await expect(page.locator('script[src]')).toHaveCount(0)
      }else{
        const site=JSON.parse((await page.locator('script[type="application/ld+json"]').textContent())!)
        expect(site).toMatchObject({'@type':'WebSite',name:'지오 워크벤치',url:canonical})
        expect(site.alternateName).toContain('geo-workbench')
        for(const phrase of ['도로명','지번','브이월드','2D','3D','SHP','GeoPackage','스냅 검수','자바스크립트','GIS','지오코딩','공간분석'])
          await expect(page.locator('#app')).toContainText(phrase,{useInnerText:true})
        for(const [name] of guides)await expect(page.locator('#app a[href="./guides/'+name+'/"]')).toBeVisible()
      }
    }
  })

  test('새 안내 두 편은 기능 예시와 저장 범위를 설명하고 모든 사용법에서 직접 연결된다',async({page})=>{
    for(const [slug] of guides){
      await page.goto('./guides/'+slug+'/')
      const nav=page.getByRole('navigation',{name:'GIS 사용법'})
      for(const path of ['excel-geocoding','distance-review'])
        await expect(nav.locator('a[href="../'+path+'/"]')).toBeVisible()
    }
    for(const [slug,section,labels] of [
      ['excel-geocoding','example',['일괄 지오코딩','Excel 결과','주소 열','위도','경도']],
      ['distance-review','report',['비교 보고서 엑셀 저장','비교 요약','장소별 오류 변화','지도 번호 확인','변화표 내부 오류','좌표']]
    ] as const){
      await page.goto('./guides/'+slug+'/')
      const body=page.locator('main')
      for(const label of labels)await expect(body).toContainText(label)
      await expect(page.locator('#'+section)).toBeVisible()
      await expect(body.locator('a[href^="../"]')).not.toHaveCount(0)
      const entry=JSON.parse((await page.locator('script[type="application/ld+json"]').textContent())!)
      expect(entry).toMatchObject({'@type':'BreadcrumbList'})
      expect(entry.itemListElement.map((item:{item:string})=>item.item)).toEqual([canonical,canonical+'guides/'+slug+'/'])
    }
  })

  test('사이트맵은 공개 문서만 포함하고 로봇 규칙은 내부 요청을 제외한다',async({request})=>{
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
    const urls=Array.from(xml.matchAll(/<loc>([^<]+)<\/loc>/g),match=>match[1])
    expect(urls.sort()).toEqual([canonical,...guides.map(([slug])=>canonical+'guides/'+slug+'/')].sort())
  })
})

test('모바일에서 사용법을 찾아 작업실의 해당 기능을 바로 연다',async({page})=>{
  await page.setViewportSize({width:320,height:800})
  await page.goto('./')
  await page.getByRole('button',{name:'GIS 사용법'}).click()
  const nav=page.getByRole('navigation',{name:'GIS 사용법'})
  for(const [slug,title] of guides){
    const link=nav.getByRole('link',{name:title})
    await expect(link).toBeVisible()
    await expect(link).toHaveAttribute('href','./guides/'+slug+'/')
  }
  await page.keyboard.press('Escape')
  const header=await page.locator('header').boundingBox()
  const examples=await page.getByRole('navigation',{name:'예제'}).boundingBox()
  expect(examples!.y+examples!.height).toBeLessThanOrEqual(header!.y+header!.height)
  await expect(nav).toBeHidden()
  for(const [slug,,,tool,heading] of guides){
    await page.goto('./guides/'+slug+'/')
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
    await page.locator('main a[href="../../#'+tool+'"]').click()
    await expect(page.getByRole('heading',{level:1,name:heading})).toBeVisible()
    if(tool==='coordinates')await expect(page.getByRole('button',{name:'변환 실행'})).toBeVisible()
  }
})
test('가로로 좁은 화면에서도 GIS 사용법의 마지막 문서까지 키보드로 이동한다',async({page})=>{
  await page.setViewportSize({width:640,height:320})
  await page.goto('./')
  await page.getByRole('button',{name:'GIS 사용법'}).click()
  const menu=page.getByRole('navigation',{name:'GIS 사용법'})
  const last=menu.getByRole('link').last()
  await last.focus()
  await expect(last).toBeInViewport({ratio:0.97})
  expect(await menu.evaluate(el=>el.getBoundingClientRect().bottom)).toBeLessThanOrEqual(320)
})

test('제작자 소개에서 공개 활동과 GitHub 프로젝트를 확인한다',async({page})=>{
  await page.goto('./guides/about/')
  await page.getByRole('link',{name:'제작자 소개',exact:true}).click()
  await expect(page.getByRole('heading',{level:1})).toContainText('정성범')
  const profile='https://github.com/jsb3182'
  for(const path of ['','/hakgudo-spatial-opt','/gis3dproject_version2_nsu_graduation','/gis_search_retry_2']){
    await expect(page.locator('main a[href="'+profile+path+'"]')).toHaveCount(1)
  }
  await expect(page.locator('iframe,img[src^="http"],form,a[href^="mailto:"]')).toHaveCount(0)
  if(process.env.VISUAL_QA)await page.screenshot({path:'build/creator.png',fullPage:true})
})

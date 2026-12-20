// 실제 공개 30 m 표고를 쓴다. 추가로 그리는 배치·필지·경로는 검증용 가상 도형이다.
// 운영 인증 없이 로컬 정적 빌드에서 작성하고 개발 서버의 별도 세션에서 다시 계산한다.
import {chromium} from 'playwright'
import {strict as assert} from 'node:assert'
import {unzipSync,strFromU8} from 'fflate'
import init from 'sql.js'

const kind=process.argv[2]??'terrain'
assert.ok(['terrain','public','seoul'].includes(kind))
const terrain=kind==='terrain'
const browser=await chromium.launch({channel:'chrome'})
const errors=[]
async function open(mobile){
  const port=mobile?5179:5194
  const page=await browser.newPage({viewport:{width:mobile?320:1360,height:850},isMobile:mobile,hasTouch:mobile,
    timezoneId:mobile?'America/New_York':'Asia/Seoul'})
  page.on('pageerror',e=>errors.push(e.name))
  const tiles=[]
  page.on('response',r=>{
    if(new URL(r.url()).pathname.startsWith('/korea/terrain/')&&r.url().endsWith('.bin'))tiles.push(r.status())
  })
  await page.goto('http://127.0.0.1:'+port+'/#terrain')
  const picker=page.locator('.national-select')
  await picker.getByLabel('경도',{exact:true}).fill(terrain?'127.125':'127')
  await picker.getByLabel('위도',{exact:true}).fill(terrain?'37.625':'37.5')
  const start=picker.getByRole('button',{name:'부지 비교 분석'})
  if(mobile)await start.tap()
  else await start.click()
  const root=page.getByRole('region',{name:'부지 비교 분석'})
  const map=root.getByRole('application',{name:'부지 분석 지도'})
  await map.waitFor()
  assert.ok(tiles.length&&tiles.every(n=>n===200))
  if(!terrain){
    await root.getByLabel('분석 자료').selectOption(kind)
    await root.locator('.source strong',{hasText:kind==='public'?'전국 공개 건물':'서울'}).waitFor()
    assert.match(await root.locator('.source').innerText(),/건물 [1-9]\d*개 중 높이 미확인/)
  }
  const press=name=>root.getByRole('button',{name,exact:true}).click()
  return {page,root,map,press}
}

// 이 시험에서 그린 사각형 1개에 한해 GeoPackage의 실제 좌표로 면적을 독립 계산한다.
async function checkGeometry(bytes){
  const SQL=await init(),db=new SQL.Database(bytes)
  try{
    const sql=q=>db.exec(q)[0].values
    assert.deepEqual(sql('PRAGMA integrity_check'),[['ok']])
    assert.deepEqual(sql('SELECT geometry_type_name,srs_id FROM gpkg_geometry_columns'),[['MULTIPOLYGON',5186]])
    const rows=sql('SELECT total_m2,visible_m2+lost_m2+gain_m2+hidden_m2+unknown_m2,geom FROM result')
    assert.equal(rows.length,1)
    const [[total,sum,blob]]=rows
    assert.ok(total>0&&Math.abs(total-sum)<1e-5)
    const g=Buffer.from(blob)
    assert.deepEqual([...g.subarray(0,4)],[71,80,0,1])
    assert.deepEqual([4,9,13,18,22,26].map(i=>g.readUInt32LE(i)),[5186,6,1,3,1,5])
    const p=Array.from({length:5},(_,i)=>[g.readDoubleLE(30+16*i),g.readDoubleLE(38+16*i)])
    assert.deepEqual(p[0],p[4])
    let area=0
    for(let i=0;i<4;i++)area+=p[i][0]*p[i+1][1]-p[i][1]*p[i+1][0]
    assert.ok(Math.abs(Math.abs(area)/2-total)<.01)
    return total
  }finally{db.close()}
}

// 비교용으로 우리 시험이 방금 내보낸 파일만 다시 연다. 제출된 외부 DB를 실행하지 않는다.
async function verifyWater(files){
  const sql=await init()
  const curves=new sql.Database(files['routes.gpkg']),rain=new sql.Database(files['rain.gpkg'])
  try{
    for(const db of [curves,rain]){
      assert.deepEqual(db.exec('PRAGMA integrity_check')[0].values,[['ok']])
      assert.deepEqual(db.exec('SELECT srs_id FROM gpkg_geometry_columns')[0].values,[[5186]])
    }
    const cells=rain.exec('SELECT change_id,count(*) FROM result GROUP BY change_id')[0].values
    assert.equal(cells.reduce((sum,[,n])=>sum+n,0),6400)
    const edges=curves.exec('SELECT dist_m,a_state,b_state,a_cm,b_cm,geom FROM result ORDER BY fid')[0].values
    let length=0
    for(const [m,a,b,ad,bd,geom] of edges){
      const line=Buffer.from(geom)
      assert.equal(line.readUInt32LE(9),2)
      const dist=Math.hypot(line.readDoubleLE(33)-line.readDoubleLE(17),line.readDoubleLE(41)-line.readDoubleLE(25))
      assert.ok(Math.abs(dist-m)<1e-6)
      assert.deepEqual([a,b,ad,bd],[3,3,null,null])
      length+=dist
    }
    assert.ok(length>150&&length<210)
    assert.equal(rain.exec('SELECT count(*) FROM result WHERE change_id=4 AND delta_cm IS NOT NULL')[0].values[0][0],0)
    const xml=strFromU8(unzipSync(files['review.xlsx'])['xl/worksheets/sheet5.xml'])
    assert.ok(xml.includes('지상 미확인')&&xml.includes('B 최대 cm')&&xml.includes('비교 제외'))
    return {cells,length}
  }finally{curves.close();rain.close()}
}
try{
  const {page,root,map,press}=await open(false)
  const draw=async(tool,points,blocked=false)=>{
    await root.getByLabel('지도에서 선택').selectOption({label:tool})
    for(const [x,y] of points){
      const box=await map.boundingBox()
      await map.click({position:{x:x*box.width,y:y*box.height}})
    }
    await press('그리기 완료')
    const alerts=await root.getByRole('alert').allTextContents()
    if(blocked){
      assert.match(alerts.join(' '),/기존 건물과 겹치/)
      await press('그리기 취소')
    }else assert.deepEqual(alerts,[])
  }
  await root.getByLabel('분석일').fill('2026-12-20')
  // 공개 건물 판본의 겹치는 배치가 거부됨을 확인한 후 비어 있는 격자에 새 배치를 그린다.
  const original=[[.56,.41],[.64,.41],[.64,.57],[.56,.57]]
  if(kind==='public')await draw('가상 건물',original,true)
  await draw('가상 건물',terrain?original:[[.59,.47],[.65,.47],[.65,.53],[.59,.53]])
  await draw('검토 필지',[[.68,.28],[.84,.28],[.84,.68],[.68,.68]])
  await draw('경로',[[.2,.3],[.78,.3]])
  await root.getByLabel('B안 불투수율').fill('75')
  const status=root.getByText('계산 완료',{exact:true})
  const calculate=async()=>{
    await press('두 안 계산')
    await status.or(root.getByRole('alert')).first().waitFor()
    if(!await status.count())throw Error(await root.getByRole('alert').innerText())
  }
  await calculate()
  await root.getByLabel('부지 질문').fill('그 건물만 3 m 낮추면?')
  await press('조건 반영')
  assert.equal(await root.getByLabel('B안 높이').inputValue(),'15')
  assert.equal(await status.count(),0)
  await calculate()
  for(const label of ['그림자','일조','강우','경로','비교'])await press(label)
  const rows=await root.locator('.results tbody tr').allTextContents()
  assert.equal(rows.length,14)
  await root.getByLabel('공간자료 포함').check()
  const waiting=page.waitForEvent('download')
  await press('검토 자료 저장')
  const stream=await (await waiting).createReadStream(),chunks=[]
  for await(const chunk of stream)chunks.push(chunk)
  const buffer=Buffer.concat(chunks)
  const contents=unzipSync(buffer)
  const total=await checkGeometry(contents['lots.gpkg'])
  const book=unzipSync(contents['review.xlsx'])
  assert.equal(Object.keys(book).filter(k=>/^xl\/worksheets\/sheet\d+\.xml$/.test(k)).length,5)
  assert.ok(strFromU8(book['xl/worksheets/sheet3.xml']).includes('>'+total+'<'))
  assert.equal(strFromU8(contents['review.html']).match(/<svg/g).length,2)
  const proof=await verifyWater(contents)
  const b=await open(true)
  await b.root.locator('summary',{hasText:'다른 검토서'}).tap()
  await b.root.getByLabel('검토 조건 복원').setInputFiles({name:'검토.zip',mimeType:'application/zip',buffer})
  await b.root.getByText('자료 일치',{exact:false}).waitFor()
  assert.deepEqual(await b.root.locator('.results tbody tr').allTextContents(),rows)
  assert.ok(await b.root.evaluate(el=>el.scrollWidth-el.clientWidth<=1))
  // 수동으로 같은 높이를 다시 지정하고 별도 세션의 실제 내보내기까지 검사한다.
  await b.root.getByLabel('B안 높이').fill('17')
  assert.equal(await b.root.getByText('계산 완료',{exact:true}).count(),0)
  await b.root.getByLabel('B안 높이').fill('15')
  await b.press('두 안 계산')
  await b.root.getByText('계산 완료',{exact:true}).waitFor()
  const second=b.page.waitForEvent('download')
  await b.press('검토 자료 저장')
  const parts=[]
  for await(const piece of await (await second).createReadStream())parts.push(piece)
  const other=unzipSync(Buffer.concat(parts))
  assert.deepEqual(Object.keys(other),Object.keys(contents))
  for(const [key,bytes] of Object.entries(other))assert.ok(Buffer.from(bytes).equals(Buffer.from(contents[key])),key)
  assert.deepEqual(await verifyWater(other),proof)
  assert.equal(await checkGeometry(other['lots.gpkg']),total)
  assert.deepEqual(errors,[])
  console.log('실제 표고·가상 배치 대조 완료',{kind,total,rows:rows.length,bytes:buffer.length})
}finally{await browser.close()}

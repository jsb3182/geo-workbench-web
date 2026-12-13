import {test,expect,type Page} from '@playwright/test'
import {zipSync} from 'fflate'
import init from 'sql.js'
import {readFile} from 'node:fs/promises'

const ring=(x:number)=>[[x,600000],[x,600010],[x+10,600010],[x+10,600000],[x,600000]]
const upload=(name:string,bytes:Uint8Array|string)=>({name,mimeType:'application/octet-stream',buffer:Buffer.from(bytes)})
const json=(name:string,...xs:number[])=>upload(name,JSON.stringify({type:'FeatureCollection',crs:{type:'name',properties:{name:'EPSG:5186'}},
  features:xs.map(x=>({type:'Feature',properties:{},geometry:{type:'Polygon',coordinates:[ring(x)]}}))}))
function shp(x:number){
  const b=Buffer.alloc(236)
  b.writeInt32BE(9994,0);b.writeInt32BE(118,24);b.writeInt32LE(1000,28);b.writeInt32LE(5,32)
  b.writeInt32BE(1,100);b.writeInt32BE(64,104);b.writeInt32LE(5,108)
  for(const offset of [36,112])[x,600000,x+10,600010].forEach((v,i)=>b.writeDoubleLE(v,offset+8*i))
  b.writeInt32LE(1,144);b.writeInt32LE(5,148)
  ring(x).flat().forEach((v,i)=>b.writeDoubleLE(v,156+8*i))
  return b
}
const prj=Buffer.from('PROJCS["Korea 2000 / Central Belt 2010",GEOGCS["Korea 2000",DATUM["Geocentric_datum_of_Korea",SPHEROID["GRS 1980",6378137,298.257222101]],PRIMEM["Greenwich",0],UNIT["degree",0.0174532925199433]],PROJECTION["Transverse_Mercator"],PARAMETER["latitude_of_origin",38],PARAMETER["central_meridian",127],PARAMETER["scale_factor",1],PARAMETER["false_easting",200000],PARAMETER["false_northing",600000],UNIT["metre",1],AUTHORITY["EPSG","5186"]]')
async function gpkg(){
  const SQL=await init()
  const db=new SQL.Database()
  try{
    db.run("PRAGMA application_id=1196444487; CREATE TABLE gpkg_geometry_columns(table_name,column_name,geometry_type_name,srs_id,z,m); CREATE TABLE gpkg_spatial_ref_sys(srs_id,organization,organization_coordsys_id,definition); INSERT INTO gpkg_spatial_ref_sys VALUES(5186,'EPSG',5186,'undefined'); CREATE TABLE gpkg_contents(table_name,data_type,srs_id)")
    for(const [i,name] of ['세 번째','네 번째'].entries()){
      const b=Buffer.alloc(8+32+9+13+80)
      b.set([71,80,0,3]);b.writeInt32LE(5186,4)
      const x=200020.06+i*9.98
      ;[x,x+10,600000,600010].forEach((v,j)=>b.writeDoubleLE(v,8+j*8))
      b[40]=1;b.writeInt32LE(6,41);b.writeInt32LE(1,45)
      b[49]=0;b.writeInt32BE(3,50);b.writeInt32BE(1,54);b.writeInt32BE(5,58)
      ring(x).flat().forEach((v,j)=>b.writeDoubleBE(v,62+j*8))
      db.run('CREATE TABLE "'+name+'" (fid INTEGER PRIMARY KEY, 도형 MULTIPOLYGON)')
      db.run("INSERT INTO gpkg_geometry_columns VALUES(?,'도형','MULTIPOLYGON',5186,0,0)",[name])
      db.run("INSERT INTO gpkg_contents VALUES(?,'features',5186)",[name])
      db.run('INSERT INTO "'+name+'" (fid,도형) VALUES(9007199254740993,?)',[b])
    }
    return upload('지적.gpkg',db.export())
  }finally{db.close()}
}
function legacyZip(){
  const zip=Buffer.from(zipSync({'abcd.shp':shp(200000),'abcd.prj':prj,'일반.shp':shp(200010.03),'일반.prj':prj}))
  // 이름 길이를 유지한 채 ZIP의 로컬 헤더와 중앙 디렉터리에 CP949 ‘경계’를 기록한다.
  for(let i=zip.indexOf('abcd.');i!==-1;i=zip.indexOf('abcd.',i+4))zip.set([0xb0,0xe6,0xb0,0xe8],i)
  return upload('윈도우.zip',zip)
}

async function mixedPackage(){
  const SQL=await init()
  const db=new SQL.Database((await gpkg()).buffer)
  try{
    db.run("CREATE TABLE 빈경계 (도형 POLYGON); INSERT INTO gpkg_geometry_columns VALUES('빈경계','도형','POLYGON',5186,0,0); INSERT INTO gpkg_contents VALUES('빈경계','features',5186)")
    const point=Buffer.alloc(29)
    point.set([71,80,0,1]);point.writeInt32LE(5186,4);point[8]=1;point.writeInt32LE(1,9)
    point.writeDoubleLE(200000,13);point.writeDoubleLE(600000,21)
    db.run("UPDATE gpkg_geometry_columns SET geometry_type_name='GEOMETRY' WHERE table_name='세 번째'")
    db.run('INSERT INTO "세 번째" (도형) VALUES(?)',[point])
    db.run("CREATE TABLE 지점 (도형 GEOMETRY); INSERT INTO gpkg_geometry_columns VALUES('지점','도형','GEOMETRY',5186,0,0); INSERT INTO gpkg_contents VALUES('지점','features',5186)")
    db.run('INSERT INTO 지점 (도형) VALUES(?)',[point])
    return upload('혼합.gpkg',db.export())
  }finally{db.close()}
}
const picker=(page:Page)=>page.locator('input[type=file][multiple]')
test.beforeEach(async({page})=>{
  await page.goto('./')
  await page.getByRole('button',{name:'스냅 검수',exact:true}).click()
})
test('GeoJSON, SHP와 부속 파일, 여러 면 테이블을 가진 GeoPackage를 함께 검수한다',async({page})=>{
  const sent:string[]=[]
  page.on('request',r=>{if(r.method()!=='GET'||r.url().includes('/api/snap'))sent.push(r.method())})
  await picker(page).setInputFiles([json('첫째.geojson',200000),upload('둘째.SHP',shp(200010.03)),upload('둘째.prj',prj),upload('둘째.dbf',Buffer.alloc(1)),await gpkg()])
  await expect(page.getByText('4 / 8')).toBeVisible()
  await expect(page.getByText('세 번째',{exact:false}).first()).toBeVisible()
  await page.getByRole('button',{name:'검사 시작'}).click()
  await expect(page.getByText('4개 면 검사 완료')).toBeVisible()
  await expect(page.getByText(/틈새 0\.030 m/).first()).toBeVisible()
  await expect(page.getByText(/중첩 0\.20 m²/).first()).toBeVisible()
  await expect(page.getByText('100.30 m²')).toBeVisible()
  await expect(page.locator('.issue').filter({hasText:'레코드 1'}).first()).toBeVisible()
  await expect(page.locator('.issue').filter({hasText:'FID 9007199254740993'}).first()).toBeVisible()
  await page.locator('.issue').first().click()
  await expect(page.locator('footer')).toContainText('줌 22.0')
  await expect(page.getByText('100.30 m²')).toBeVisible()
  await page.getByLabel('검사 범위').selectOption({label:'레이어별로 따로'})
  await page.getByRole('button',{name:'검사 시작'}).click()
  await expect(page.getByText('비교할 이웃 면이 없습니다.')).toBeVisible()
  expect(sent).toEqual([])
})
test('압축 SHP와 개별 파일 8개까지 추가하고 초과분을 거부하며 삭제와 재검사를 지원한다',async({page})=>{
  const zip=zipSync({'폴더/경계.shp':shp(200000),'폴더/경계.prj':prj,'폴더/경계.shx':new Uint8Array(8)})
  await picker(page).setInputFiles(upload('경계.zip',zip))
  await expect(page.getByText('1 / 8')).toBeVisible()
  await picker(page).setInputFiles(Array.from({length:7},(_,i)=>json(i+'.geojson',200100+100*i,200110.04+100*i)))
  await expect(page.getByText('8 / 8')).toBeVisible()
  await picker(page).setInputFiles(json('초과.json',200000))
  await expect(page.getByRole('alert')).toContainText('8개')
  await page.getByRole('button',{name:'검사 시작'}).click()
  await expect(page.getByText('15개 면 검사 완료')).toBeVisible()
  await expect(page.locator('.issue').filter({hasText:'틈새'})).toHaveCount(7)
  await page.getByRole('button',{name:'0.geojson 삭제'}).click()
  await expect(page.getByText('7 / 8')).toBeVisible()
  await expect(page.locator('.issue')).toHaveCount(0)
  await page.getByRole('button',{name:'전체 삭제'}).click()
  await expect(page.getByText('0 / 8')).toBeVisible()
})
test('SHP 단독 좌표계 지정과 손상 파일 오류, 첫 면 이외의 중첩을 확인한다',async({page})=>{
  await picker(page).setInputFiles(upload('단독.shp',shp(200500)))
  await page.getByLabel('단독.shp 좌표계').selectOption('5186')
  await picker(page).setInputFiles(upload('오류.gpkg','파일 오류'))
  await expect(page.getByRole('alert')).toContainText('오류.gpkg')
  await picker(page).setInputFiles(json('내부.geojson',200000,200100,200109))
  await page.getByRole('button',{name:'검사 시작'}).click()
  await expect(page.getByText(/중첩 10\.00 m²/)).toBeVisible()
  await expect(page.getByText('4개 면 검사 완료')).toBeVisible()
})

test('공개판에서 내보낸 GeoPackage를 다시 읽고 맞닿은 경계의 오류가 없는지 확인한다',async({page})=>{
  test.skip(process.env.TEST_DEMO!=='1','공개판 내보내기 검사')
  await page.getByRole('button',{name:'필지 추출 예제'}).click()
  const download=page.waitForEvent('download')
  await page.getByRole('button',{name:'다운로드'}).click()
  const file=await download
  await page.getByRole('button',{name:'스냅 검수',exact:true}).click()
  await picker(page).setInputFiles(upload('다시읽기.gpkg',await readFile(await file.path())))
  await expect(page.getByText('1 / 8')).toBeVisible()
  await page.getByRole('button',{name:'검사 시작'}).click()
  await expect(page.getByText('3개 면 검사 완료')).toBeVisible()
  await expect(page.getByText('발견된 오류가 없습니다.')).toBeVisible()
})
test('서로 다른 좌표계의 레이어 사이에서만 검사하고 레이어별 결과를 걸러 본다',async({page})=>{
  const proj4=(await import('proj4')).default
  const source='+proj=tmerc +lat_0=38 +lon_0=127 +k=1 +x_0=200000 +y_0=600000 +ellps=GRS80 +units=m +no_defs'
  const polygon={type:'Polygon',coordinates:[ring(200010.03).map(p=>proj4(source,'EPSG:4326',p))]}
  await picker(page).setInputFiles([json('대상.geojson',200000,199991),upload('위경도.json',JSON.stringify(polygon)),json('먼 곳.json',200500)])
  await page.getByLabel('검사 범위').selectOption('between')
  await page.getByLabel('보정 방식').selectOption({label:'공유 경계 동기화'})
  await page.getByRole('button',{name:'검사 시작'}).click()
  await expect(page.getByText(/틈새 0\.030 m/)).toBeVisible()
  await expect(page.getByText('100.30 m²')).toBeVisible()
  await expect(page.locator('.issue').filter({hasText:'중첩'})).toHaveCount(0)
  await page.getByLabel('결과 레이어').selectOption({label:'먼 곳.json (0)'})
  await expect(page.getByText('이 레이어에 해당하는 오류가 없습니다.')).toBeVisible()
  await page.getByLabel('결과 레이어').selectOption({label:'위경도.json (2)'})
  await expect(page.locator('.issue')).toHaveCount(2)
  await page.getByRole('button',{name:'지오코딩',exact:true}).click()
  await page.getByRole('button',{name:'스냅 검수',exact:true}).click()
  await expect(page.getByText('4개 면 검사 완료')).toBeVisible()
})
test('면 이외의 입력과 압축 해제 후 20MB를 넘는 ZIP을 거부한다',async({page})=>{
  await picker(page).setInputFiles(upload('점.json',JSON.stringify({type:'Point',coordinates:[127,38]})))
  await expect(page.getByRole('alert')).toContainText('면 도형')
  if(process.env.TEST_DEMO==='1'){
    const oversized=zipSync({'큰파일.shp':new Uint8Array(20*1024**2+1)})
    await picker(page).setInputFiles(upload('큰파일.zip',oversized))
    await expect(page.getByRole('alert')).toContainText('20MB')
  }
  await expect(page.getByText('0 / 8')).toBeVisible()
})

test('ZIP 안의 CP949와 UTF-8 한글 레이어 이름을 구분하고 각각의 좌표계를 연결한다',async({page})=>{
  await picker(page).setInputFiles(legacyZip())
  await expect(page.getByLabel('윈도우.zip / 경계.shp 좌표계')).toHaveValue('5186')
  await expect(page.getByLabel('윈도우.zip / 일반.shp 좌표계')).toHaveValue('5186')
  await page.getByRole('button',{name:'검사 시작'}).click()
  await expect(page.getByText('2개 면 검사 완료')).toBeVisible()
})

test('GeoPackage의 빈 레이어와 일반 도형 열의 점을 제외하고 면이 있는 레이어만 8개까지 센다',async({page})=>{
  const base=Array.from({length:6},(_,i)=>json(i+'.geojson',200100+i*100))
  await picker(page).setInputFiles([...base,await mixedPackage()])
  await expect(page.getByText('8 / 8')).toBeVisible()
  await expect(page.getByText('혼합.gpkg / 세 번째',{exact:true})).toBeVisible()
  await expect(page.getByText('혼합.gpkg / 네 번째',{exact:true})).toBeVisible()
  await page.getByRole('button',{name:'검사 시작'}).click()
  await expect(page.getByText('8개 면 검사 완료')).toBeVisible()
  await expect(page.getByText(/중첩 0\.20 m²/)).toBeVisible()
})

test('빈 도형 뒤의 원본 식별자를 보존하고 양 끝이 만나는 10cm 틈을 표시한다',async({page})=>{
  const sample=JSON.parse(json('예제.geojson',200000,200010).buffer.toString())
  sample.features[0].geometry.coordinates[0].splice(3,0,[200009.90,600005])
  sample.features[0].id='필지-17'
  sample.features.unshift({type:'Feature',geometry:null,properties:{}})
  await picker(page).setInputFiles(upload('원본.geojson',JSON.stringify(sample)))
  await page.getByRole('button',{name:'검사 시작'}).click()
  const issue=page.locator('.issue').filter({hasText:'틈새 0.100 m'})
  await expect(issue).toContainText('원본.geojson ID 필지-17')
  await expect(issue).toContainText('원본.geojson 3번')
})
test('웹에서 여러 번 나눠 추가해도 전체 도형 한도를 지키고 기존 레이어를 유지한다',async({page})=>{
  test.skip(process.env.TEST_DEMO!=='1','웹 한도')
  await picker(page).setInputFiles(json('기존.geojson',200000))
  await expect(page.getByText('1 / 8')).toBeVisible()
  const shape=JSON.parse(json('예제.geojson',200010).buffer.toString()).features[0]
  await picker(page).setInputFiles(upload('다수.geojson',JSON.stringify({type:'FeatureCollection',features:Array(20000).fill(shape)})))
  await expect(page.getByRole('alert')).toContainText('면 2만 건')
  await expect(page.getByText('1 / 8')).toBeVisible()
  await picker(page).setInputFiles(json('추가.geojson',200010.03))
  await expect(page.getByText('2 / 8')).toBeVisible()
})
test('웹에서 지나치게 많은 ZIP 항목은 추출을 중단한다',async({page})=>{
  test.skip(process.env.TEST_DEMO!=='1','웹 한도')
  const files=Object.fromEntries(Array.from({length:513},(_,i)=>[i+'.txt',new Uint8Array()]))
  await picker(page).setInputFiles(upload('목록.zip',zipSync(files)))
  await expect(page.getByRole('alert')).toContainText('512개')
})

test('웹에서 정점 합계가 초과된 새 레이어는 등록하지 않는다',async({page})=>{
  test.skip(process.env.TEST_DEMO!=='1','웹 한도')
  const coords=Array(400001).fill([127,37])
  await picker(page).setInputFiles(upload('정점.geojson',JSON.stringify({type:'Polygon',coordinates:[coords]})))
  await expect(page.getByRole('alert')).toContainText('정점 40만 개')
  await expect(page.getByText('0 / 8')).toBeVisible()
})
test('웹에서 작업 시간이 넘으면 워커만 중단하고 다시 파일을 받을 수 있다',async({page})=>{
  test.skip(process.env.TEST_DEMO!=='1','웹 한도')
  await page.clock.install()
  const path=/\/snap\.worker(?:-[\w-]+\.js|\.ts.*)$/
  await page.route(path,route=>route.fulfill({status:200,contentType:'text/javascript',body:'self.onmessage=()=>{}'}))
  await picker(page).setInputFiles(json('대기.geojson',200000))
  await expect(page.getByText('파일 읽는 중')).toBeVisible()
  await page.clock.fastForward(61000)
  await expect(page.getByRole('alert')).toContainText('60초')
  await page.unroute(path)
  await picker(page).setInputFiles(json('정상.geojson',200010))
  await expect(page.getByText('1 / 8')).toBeVisible()
})

test('여러 면 테이블의 64비트 기본키는 저장 후에도 같은 정수로 남는다',async({page})=>{
  await picker(page).setInputFiles(await gpkg())
  await expect(page.getByText('2 / 8')).toBeVisible()
  await page.getByRole('button',{name:'검사 시작'}).click()
  const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'GeoPackage 저장'}).click()])
  const SQL=await init()
  const db=new SQL.Database(await readFile(await download.path()))
  try{
    for(const table of ['layer_1','layer_2']){
      expect(db.exec('select cast(fid as text) from '+table)[0].values).toEqual([['9007199254740993']])
    }
  }finally{db.close()}
})

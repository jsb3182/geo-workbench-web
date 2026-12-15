import {test,expect} from '@playwright/test'
import {readFile} from 'node:fs/promises'
import init from 'sql.js'
import type {Feature,Polygon} from 'geojson'
import {geoPackage} from '../src/features/snap/gpkgExport'

const point=(properties:Record<string,unknown>):Feature=>({type:'Feature',geometry:{type:'Point',coordinates:[127,38]},properties})
const ring=(x:number)=>[[x,38],[x+0.01,38],[x+0.01,38.01],[x,38.01],[x,38]]

test('점 직렬화 시 좌표와 속성, 뒤 행의 열, 중복 이름과 따옴표를 보존한다',async()=>{
  const SQL=await init()
  const features=[point({fid:'기존 번호',Geom:1,'열"이름':'값',ID:'0002',id:'한글',메모:{분류:2}}),point({추가:'두 번째'})]
  const db=new SQL.Database(geoPackage(SQL,features,5186))
  try{
    expect(db.exec('PRAGMA integrity_check')[0].values).toEqual([['ok']])
    expect(db.exec('PRAGMA foreign_key_check')).toEqual([])
    expect(db.exec('SELECT geometry_type_name, srs_id FROM gpkg_geometry_columns')[0].values).toEqual([['POINT',5186]])
    const table=db.exec('SELECT * FROM result ORDER BY fid')[0]
    expect(table.columns).toEqual(['fid','geom','fid_2','Geom_2','열"이름','ID','id_2','메모','추가'])
    expect(table.values[0].slice(2)).toEqual(['기존 번호',1,'값','0002','한글','{"분류":2}',null])
    expect(table.values[1].at(-1)).toBe('두 번째')
    const raw=Buffer.from(table.values[0][1] as Uint8Array)
    expect(raw.length).toBe(29)
    expect(raw.readInt32LE(4)).toBe(5186)
    expect(raw.readUInt32LE(9)).toBe(1)
    expect(raw.readDoubleLE(13)).toBeCloseTo(200000,5)
    expect(raw.readDoubleLE(21)).toBeCloseTo(600000,5)
  }finally{db.close()}
})

test('면과 멀티폴리곤 직렬화 시 내부 고리와 개별 WKB 헤더를 유지한다',async()=>{
  const SQL=await init()
  const polygon:Polygon={type:'Polygon',coordinates:[ring(127),[[127.002,38.002],[127.003,38.004],[127.004,38.002],[127.002,38.002]]]}
  const one:Feature={type:'Feature',properties:null,geometry:polygon}
  const two:Feature={type:'Feature',properties:null,geometry:{type:'MultiPolygon',coordinates:[polygon.coordinates,[ring(127.02)]]}}
  const db=new SQL.Database(geoPackage(SQL,[one,two],4326))
  try{
    expect(db.exec('SELECT geometry_type_name FROM gpkg_geometry_columns')[0].values).toEqual([['MULTIPOLYGON']])
    const rows=db.exec('SELECT geom FROM result ORDER BY fid')[0].values
    const raw=Buffer.from(rows[1][0] as Uint8Array)
    expect(raw.readUInt32LE(9)).toBe(6)
    expect(raw.readUInt32LE(13)).toBe(2)
    expect(raw.readUInt32LE(18)).toBe(3)
    expect(raw.readUInt32LE(22)).toBe(2)
    expect(raw.readUInt32LE(179)).toBe(3)
    expect(raw.readDoubleLE(191)).toBeCloseTo(127.02,8)
    expect(Buffer.from(rows[0][0] as Uint8Array).readUInt32LE(13)).toBe(1)
  }finally{db.close()}
})

test('공개판 일괄 주소의 기본 GeoPackage 파일은 성공한 점과 원본 열을 담는다',async({page})=>{
  test.skip(process.env.TEST_DEMO!=='1','공개판 일괄 지오코딩 전용 검사')
  await page.goto('./')
  await page.getByRole('button',{name:'예제',exact:true}).click()
  await page.getByRole('button',{name:'파일 일괄',exact:true}).click()
  await page.locator('input[type=file]:not([multiple])').setInputFiles({
    name:'sample.csv',mimeType:'text/csv',buffer:Buffer.from('주소,번호,lon\n수림동 4-1,0012,원본\n미일치,0013,제외')
  })
  await page.getByRole('button',{name:'일괄 지오코딩',exact:true}).click()
  await expect(page.getByLabel('파일 형식')).toHaveValue('gpkg')
  const waiting=page.waitForEvent('download')
  await page.getByRole('button',{name:'다운로드',exact:true}).click()
  const file=await waiting
  expect(file.suggestedFilename()).toBe('result.gpkg')
  const SQL=await init(),db=new SQL.Database(await readFile(await file.path()))
  try{
    expect(db.exec('SELECT 주소, 번호, lon_원본, typeof(lon) FROM result')[0].values).toEqual([['수림동 4-1','0012','원본','real']])
    expect(db.exec('SELECT geometry_type_name FROM gpkg_geometry_columns')[0].values).toEqual([['POINT']])
  }finally{db.close()}
})

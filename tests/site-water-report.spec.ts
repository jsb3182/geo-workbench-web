import {test,expect} from '@playwright/test'
import {unzipSync,strFromU8} from 'fflate'
import init from 'sql.js'
import {calculateSite} from '../src/features/site/calculate'
import {defaults,type Location} from '../src/features/site/siteSource'
import {bundle,restore,discrepancy,equal} from '../src/features/site/report'
import {xy} from '../src/core/geo'

test('84·85 좌표 선택에만 수심과 경로를 기록하고 도형 위치·시각·보류와 각 파일 변경을 검산한다',async()=>{
  const grid={n:80,d:4,z:new Float64Array(6400).fill(20)}
  const site:Location={at:[127.125,37.625],grid,source:'검증',kind:'terrain',version:'v1',built:'2026-12-19',blocks:[]}
  const s=defaults(grid)
  s.roads=[{line:[[-168,2],[168,2]],ground:true},{line:[[20,40],[44,40]],ground:false}]
  s.rain=30;s.loss=0;s.plan[0].paved=0;s.plan[1].paved=100
  s.plan[1].line=[[12,-12],[24,-12],[24,12],[12,12]]
  const r=calculateSite(site,s),sql=await init()
  const brief=unzipSync(await bundle(site,s,r,15))
  expect(Object.keys(brief)).toEqual(['conditions.json','review.xlsx','review.html'])
  const book=unzipSync(brief['review.xlsx'])
  expect(strFromU8(book['xl/worksheets/sheet5.xml'])).toContain('지상 미확인')
  expect(strFromU8(brief['review.html'])).toContain('비교 제외')
  const full=await bundle(site,s,r,15,sql)
  expect(full.length).toBeLessThanOrEqual(4000000)
  const files=unzipSync(full)
  const road=new sql.Database(files['routes.gpkg']),rain=new sql.Database(files['rain.gpkg'])
  try{
    for(const db of [road,rain]){
      expect(db.exec('PRAGMA integrity_check')[0].values).toEqual([['ok']])
      expect(db.exec('SELECT srs_id FROM gpkg_geometry_columns')[0].values).toEqual([[5186]])
    }
    const sections=road.exec('SELECT route_no,dist_m,a_reason,b_reason,a_cm,b_cm,geom FROM result ORDER BY fid')[0].values
    expect(sections.reduce((sum,v)=>sum+Number(v[1]),0)).toBeCloseTo(360,8)
    expect(sections.filter(v=>v[0]===2).every(v=>v[2]==='지상 미확인'&&v[4]==null&&v[5]==null)).toBe(true)
    expect(sections.some(v=>v[3]==='건물'&&v[5]==null&&v[4]!=null)).toBe(true)
    const line=Buffer.from(sections[0][6] as Uint8Array)
    const [x,y]=xy(site.at,4326,5186)
    expect(line.readUInt32LE(9)).toBe(2)
    expect(line.readDoubleLE(17)).toBeCloseTo(x-168,3)
    expect(line.readDoubleLE(25)).toBeCloseTo(y-2,3)
    expect(rain.exec('SELECT count(*),min(minute),max(minute) FROM result')[0].values).toEqual([[6400,30,30]])
    expect(rain.exec('SELECT count(*) FROM result WHERE b_cm IS NULL AND change_id=4')[0].values).toEqual([[18]])
    expect(rain.exec('SELECT count(*) FROM result WHERE change_id=1')[0].values[0][0]).toBeGreaterThan(0)
    const ring=Buffer.from(rain.exec('SELECT geom FROM result WHERE fid=1')[0].values[0][0] as Uint8Array)
    expect(ring.readUInt32LE(9)).toBe(3)
    expect(ring.readDoubleLE(21)).toBeCloseTo(x-160,3)
    expect(ring.readDoubleLE(29)).toBeCloseTo(y+160,3)
  }finally{road.close();rain.close()}
  for(const [name,part] of Object.entries(files)){
    const copy=full.slice(),start=Buffer.from(copy).indexOf(part)
    expect(start).toBeGreaterThan(0)
    copy[start+Math.floor(part.length/2)]^=1
    expect(discrepancy(full,copy)).toContain(name)
  }
  expect(discrepancy(full,full.subarray(0,full.length-50))).toContain('ZIP')
  const again=restore(full,site)
  expect(equal(full,await bundle(site,again.settings,calculateSite(site,again.settings),again.frame,sql))).toBe(true)
  await expect(bundle(site,s,r,91,sql)).rejects.toThrow()
})

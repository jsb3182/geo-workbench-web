import {test,expect} from '@playwright/test'
import {unzipSync,strFromU8} from 'fflate'
import init from 'sql.js'
import {calculateSite} from '../src/features/site/calculate'
import {defaults,type Location} from '../src/features/site/siteSource'
import {bundle,restore,equal} from '../src/features/site/report'

test('80 좌표 기본 제외, 인쇄 지도와 엑셀·공간 도형 재개방, 조건 복원과 변조 대조',async()=>{
  const grid={n:80,d:4,z:new Float64Array(6400).fill(33)}
  const site:Location={at:[127.125,37.625],grid,source:'검증',kind:'terrain',version:'v1',built:'2026-12-19',blocks:[]}
  const s=defaults(grid)
  s.lots.push({id:'필지 1',polygons:[[[[40,0],[80,0],[80,40],[40,40],[40,0]]]]})
  s.plan[1].line=[[12,-12],[24,-12],[24,12],[12,12]]
  const result=calculateSite(site,s)
  const brief=await bundle(site,s,result,4)
  const plain=unzipSync(brief)
  expect(Object.keys(plain)).toEqual(['conditions.json','review.xlsx','review.html'])
  expect(strFromU8(plain['conditions.json'])).not.toContain('127.125')
  expect(strFromU8(plain['review.html']).match(/<svg/g)).toHaveLength(2)
  expect(()=>restore(brief,site)).toThrow()
  const SQL=await init()
  const full=await bundle(site,s,result,4,SQL)
  const files=unzipSync(full)
  const db=new SQL.Database(files['lots.gpkg'])
  try{
    expect(db.exec('PRAGMA integrity_check')[0].values[0][0]).toBe('ok')
    expect(db.exec('SELECT count(*),total_m2 FROM result')[0].values[0]).toEqual([1,1600])
  }finally{db.close()}
  const book=unzipSync(files['review.xlsx'])
  expect(strFromU8(book['xl/worksheets/sheet3.xml'])).toContain('1600')
  const copy=restore(full,site)
  expect(copy.settings).toEqual(s)
  expect(copy.frame).toBe(4)
  expect(()=>restore(full,{...site,version:'v2'})).toThrow()
  const replay=await bundle(site,copy.settings,calculateSite(site,copy.settings),copy.frame,SQL)
  expect(equal(full,replay)).toBe(true)
  replay[replay.length-30]^=1
  expect(equal(full,replay)).toBe(false)
  expect(()=>restore(replay.slice(0,40),site)).toThrow()
})

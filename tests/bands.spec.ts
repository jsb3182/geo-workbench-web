import {test,expect} from '@playwright/test'
import {unzipSync,strFromU8} from 'fflate'
import {bufferLayer,distanceBands,impactedParcels} from '../src/features/analysis/layerIntersection'
import {parseDistances} from '../src/features/analysis/distanceBands'
import {bandWorkbook} from '../src/features/analysis/bandWorkbook'
import type {Layer,Surface} from '../src/features/snap/snap'

const ring=(x:number,w:number,y=2,h=4)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]].map(([u,v])=>[200000+u,600000+v])
const box=(x:number,w:number,y=2,h=4):Surface=>({type:'Polygon',coordinates:[ring(x,w,y,h)]})
const layer=(...faces:Surface[]):Layer=>({name:'경계',crs:'5186',xyOnly:true,source:{size:0},faces,
  rows:[{values:{}},...faces.map((_,face)=>({face,values:{비고:'원본속성제외'}}))]})
const source={layer:layer(box(0,10,0,10),box(8,10,0,10))}
const parcels={layer:layer(box(-2,2),box(-3,2),box(1,3),box(6,6),box(20,2),box(18,4),box(30,1),
  {type:'MultiPolygon',coordinates:[[ring(-2,1)],[ring(30,1)]]})}

const edges=[2,4,8]
test('구간별 교차 면적은 바깥 띠와 일치하며 겹친 사업 구역·반복 행·빈 구간을 구분한다',()=>{
  const {bands,stats}=distanceBands(source,parcels,edges)
  expect(stats.checked).toBe(8)
  expect(stats.sources).toBe(2)
  expect(stats.bands.map(b=>[b.from,b.to,b.count,b.overlap])).toEqual([[0,2,4,24],[2,4,3,20],[4,8,0,0]])
  expect(stats.rows.map(r=>[r.row,r.area,...r.hits])).toEqual([[2,8,8,0,0],[3,8,4,4,0],[6,8,0,8,0],[7,16,8,8,0],[9,8,4,0,0]])
  expect(stats.overlap).toBe(44)
  expect(stats.multiple).toBe(2)
  const outer=bufferLayer(source,8,true).ring
  expect(bands.area).toBeCloseTo(outer.area,6)
  expect(stats.overlap).toBeCloseTo(impactedParcels(parcels,outer.layer).overlap,6)
  expect(bands.layer.rows.map(r=>r.values.parcels)).toEqual([4,3,0])
  expect(JSON.stringify({bands,stats})).not.toContain('원본속성제외')
})
test('선택 순서와 무관하게 원본 행을 유지하며 한 필지의 여러 조각은 같은 구간에서 한 번 센다',()=>{
  const piece:Surface={type:'MultiPolygon',coordinates:[[ring(-2,1)],[ring(10,1)]]}
  const a={...source,ids:[0]},b={layer:layer(piece,box(2,1),piece,box(18,1)),ids:[3,2,1,0]}
  const {stats}=distanceBands(a,b,edges)
  expect(stats.rows.map(r=>r.row)).toEqual([2,4])
  expect(stats.bands.map(b=>b.count)).toEqual([2,0,0])
  expect(stats.overlap).toBe(16)
  expect(distanceBands(a,{...b,ids:[1,3]},edges).stats.rows).toEqual([])
  const cross=distanceBands(a,{layer:layer(box(9,10))},edges).stats
  expect(cross.rows[0].hits).toEqual([8,8,16])
  expect(cross.multiple).toBe(1)
})
test('거리와 구간 수, 선택값, 누적 후보와 정점 한도를 화면과 작업자에서 검사한다',()=>{
  expect(parseDistances(' 0.1, 2.5,50000 ')).toEqual([.1,2.5,50000])
  expect(parseDistances('1,2,3,4,5')).toHaveLength(5)
  for(const s of ['','0,1','0.09,3','2,50001','3,3','5,1','1,2,3,4,5,6','1','1,,3','1,2,','1e2,200','-1,4','a,20','1,Infinity'])expect(parseDistances(s)).toBeUndefined()
  for(const e of [[],[1],[2,2],[0,4],[5,2],[NaN,1],[1,Infinity],[1,2,3,4,5,6]])expect(()=>distanceBands(source,parcels,e)).toThrow(/거리/)
  expect(()=>distanceBands({...source,ids:[0,0]},parcels,edges)).toThrow(/선택/)
  expect(()=>distanceBands(source,parcels,edges,{vertices:12})).toThrow(/정점/)
  expect(()=>distanceBands(source,parcels,edges,{pairs:8})).toThrow(/후보/)
})
test('엑셀은 구간 통계와 필지별 숫자 행렬, 집계 기준을 담고 좌표·입력 속성·수식을 제외한다',()=>{
  const {stats}=distanceBands(source,parcels,edges)
  const files=unzipSync(bandWorkbook(stats))
  const text=(path:string)=>strFromU8(files['xl/'+path+'.xml'])
  expect(text('workbook')).toMatch(/구간별 통계.*필지별 비교.*집계 기준/)
  expect(text('worksheets/sheet1')).toContain('교차 면적 증감')
  expect(text('worksheets/sheet2')).toContain('autoFilter ref="A1:K6"')
  expect(text('worksheets/sheet2')).toMatch(/r="G3"[^>]*><v>0.5<\/v>/)
  expect(text('worksheets/sheet3')).toContain('EPSG:5186')
  for(const bytes of Object.values(files))expect(strFromU8(bytes)).not.toMatch(/원본속성제외|200000|600000|<f[ >]|externalLink|TargetMode="External"/)
  expect(()=>bandWorkbook({...stats,rows:[]})).toThrow(/필지/)
  const bad=structuredClone(stats)
  bad.rows[0].hits[0]=NaN
  expect(()=>bandWorkbook(bad)).toThrow()
})

test('떨어진 두 구역의 띠에 걸친 다중 면과 합쳐진 바깥 띠의 면적을 원본 행별로 대조한다',()=>{
  const a={layer:layer(box(0,10,0,10),box(20,10,0,10))}
  const b={layer:layer({type:'MultiPolygon',coordinates:[[ring(-2,2)],[ring(30,2)]]},box(10,10),box(-9,48,-9,28))}
  const {stats,bands}=distanceBands(a,b,[.5,2,4,6,8])
  expect(stats.bands[0].count).toBe(3)
  expect(stats.rows[0].hits).toEqual([4,12,0,0,0])
  expect(stats.rows[1].hits).toEqual([4,12,16,8,0])
  const full=bufferLayer(a,8,true).ring
  expect(bands.area).toBeCloseTo(full.area,6)
  for(const [i,r] of stats.rows.entries()){
    const single=impactedParcels({...b,ids:[i]},full.layer)
    expect(r.hits.reduce((sum,v)=>sum+v,0)).toBeCloseTo(single.overlap,6)
  }
})

test('다섯 구간의 비교표를 2만 행까지 저장하고 제한을 넘는 행은 거부한다',()=>{
  const {stats}=distanceBands(source,{layer:layer(box(-8,8))},[1,2,3,4,8])
  stats.checked=stats.multiple=20000
  stats.rows=Array.from({length:stats.checked},(_,i)=>({...stats.rows[0],row:i+1}))
  stats.overlap*=stats.checked
  for(const band of stats.bands){
    band.count=stats.checked
    band.overlap*=stats.checked
  }
  const files=unzipSync(bandWorkbook(stats))
  expect(strFromU8(files['xl/worksheets/sheet2.xml'])).toContain('autoFilter ref="A1:O20001"')
  stats.rows.push({...stats.rows[0],row:20001})
  expect(()=>bandWorkbook(stats)).toThrow(/필지/)
})

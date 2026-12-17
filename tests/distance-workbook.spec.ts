import {expect,test} from '@playwright/test'
import {strFromU8,unzipSync} from 'fflate'
import readXlsxFile from 'read-excel-file/universal-single-thread'
import {distanceWorkbook,type DistanceExport} from '../src/features/map/distanceWorkbook'

const start={address:'=HYPERLINK("예제","출발")',road:'서울 & 가온로',lon:127.31234567,lat:36.98765432,
  x:812341,y:934561,source:'숨긴속성',parcel:'겹치는 지번'}
const far={...start,address:'@가람역',road:'',parcel:'나래동 1',lon:128.65432123,lat:37.12345321}
const near={...start,address:'<예제> & "가온"',lon:126.666789,lat:37.235746}
const path={meters:3456.7,startGap:0,endGap:21,line:[[125.987123,34.765432]],note:'비공개경로'}
const input:DistanceExport={start,startIndex:1,sort:'road',ascending:false,coordinates:false,
  rows:[{index:2,place:near,direct:2897.631,path},
    {index:0,place:far,direct:144326.953,reason:'두 지점 사이에 연결된 자동차 경로가 없습니다'}]}

function check(bytes:Uint8Array){
  const zip=unzipSync(bytes)
  const xml=Object.values(zip).map(s=>strFromU8(s)).join('')
  expect(xml).not.toMatch(/<f\b|<hyperlink\b|externalLink|TargetMode="External"|vbaProject|812341|934561|비공개경로|125\.987123|34\.765432|숨긴속성|겹치는 지번/i)
  expect(xml).toContain('state="frozen"')
  return xml
}

test('거리표 원본 순번·정렬·출발지와 수식 형태 문자열을 보존하고 좌표 제외 시 모든 시트에서 좌표를 뺀다',async()=>{
  const bytes=distanceWorkbook(input)
  const xml=check(bytes)
  for(const p of [start,near,far])for(const value of [p.lon,p.lat])expect(xml).not.toContain(String(value))
  expect(xml).not.toMatch(/경도|위도|EPSG:4326/)
  expect(xml).toContain('autoFilter ref="A1:I3"')
  const [sheet,settings]=await readXlsxFile(bytes)
  expect(sheet.sheet).toBe('거리 비교')
  expect(sheet.data[1]).toEqual([1,3,near.address,near.road,2897.6,3456.7,'연결',0,21])
  expect(sheet.data[2]).toEqual([2,1,far.address,far.parcel,144327,null,input.rows[1].reason,null,null])
  expect(settings.sheet).toBe('비교 기준')
  expect(settings.data).toEqual(expect.arrayContaining([['출발지 번호',2],['출발지',start.address],['출발지 주소',start.road],
    ['정렬 기준','도로 최단거리'],['정렬 순서','내림차순'],['좌표 저장','제외']]))
})

test('좌표 포함 시 양 끝의 경도·위도를 숫자로 내보내고 경로 좌표나 투영좌표는 기록하지 않는다',async()=>{
  const bytes=distanceWorkbook({...input,coordinates:true})
  expect(check(bytes)).toContain('autoFilter ref="A1:M3"')
  const [sheet,settings]=await readXlsxFile(bytes)
  expect(sheet.data[0].slice(9)).toEqual(['출발지 경도','출발지 위도','목적지 경도','목적지 위도'])
  expect(sheet.data.slice(1).map(row=>row.slice(9))).toEqual([near,far].map(p=>[start.lon,start.lat,p.lon,p.lat]))
  expect(settings.data.flat().join(' ')).toContain('EPSG:4326')
})

test('같은 거리의 목적지는 담은 번호와 무관하게 전달받은 화면 순서를 지킨다',async()=>{
  const rows=input.rows.map(row=>({...row,direct:20}))
  const [sheet]=await readXlsxFile(distanceWorkbook({...input,rows,sort:'direct',ascending:true}))
  expect(sheet.data.slice(1).map(row=>row[1])).toEqual([3,1])
})

test('출발지를 마지막에 담아도 아홉 곳의 지도 번호와 직선거리만 저장할 수 있다',async()=>{
  const rows=Array.from({length:9},(_,index)=>({index,place:far,direct:100+index})).reverse()
  const [sheet,criteria]=await readXlsxFile(distanceWorkbook({...input,rows,startIndex:9,sort:'direct',unavailable:'중단'}))
  expect(sheet.data.slice(1).map(r=>r[1])).toEqual([9,8,7,6,5,4,3,2,1])
  expect(sheet.data[1].slice(4)).toEqual([108,null,'중단',null,null])
  expect(criteria.data).toContainEqual(['출발지 번호',10])
})

test('빈 결과·중복 번호·잘못된 거리나 좌표 선택은 내보내지 않는다',()=>{
  const row=input.rows[0]
  for(const invalid of [{rows:[]},{rows:[row,row]}, {rows:[{...row,index:1}]},
    {rows:[{...row,direct:NaN}]},{rows:[{...row,direct:-1}]},
    {rows:[{...row,path:{...path,meters:0}}]}, {rows:[{...row,path:{...path,endGap:Infinity}}]},
    {coordinates:true,start:{...start,lat:92}},{coordinates:'false'}]){
    expect(()=>distanceWorkbook({...input,...invalid} as DistanceExport)).toThrow()
  }
})

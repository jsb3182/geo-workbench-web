import {expect,test} from '@playwright/test'
import {strFromU8,unzipSync} from 'fflate'
import readXlsxFile from 'read-excel-file/universal-single-thread'
import {straight} from '../src/features/chat/spatial'
import {distanceWorkbook,type DistanceExport} from '../src/features/map/distanceWorkbook'
import {readDistanceBook} from '../src/features/map/distanceReader'
import {changeWorkbook} from '../src/features/map/changeWorkbook'

const start={address:'=HYPERLINK("예제","출발")',road:'가온로 & 나래길',parcel:'',lon:127.12345678,lat:36.12345678}
const place=(index:number)=>({...start,address:index===9?'<예제> & "도착"':'장소 '+(index+1),lon:start.lon+(index+1)/1000,
  road:'주소 '+(index+1),source:'제외할 속성',parcel:'중복 지번'})
const path=(meters:number)=>({meters,startGap:0,endGap:3,line:[[125.67123456,34.7654321]],note:'내부 경로'})

async function fixture(){
  const rows=[0,2,3,4,5,6,7,8,9].map(index=>{
    const p=place(index)
    return {index,place:p,direct:straight([start.lon,start.lat],[p.lon,p.lat])}
  })
  const options:DistanceExport={start,startIndex:1,sort:'direct',ascending:true,coordinates:true,rows}
  const saved=[101.2,600.05,'미연결',900,'중단',960,'미연결',1200,1300]
  const current=[301.3,580.7,700,'미연결',950,960,'미연결',1200.04,1400]
  const distances=(values:(number|string)[])=>rows.map((row,i)=>{
    const v=values[i]
    return {...row,...(typeof v==='number'?{path:path(v)}:{reason:v})}
  })
  const baseline=await readDistanceBook(distanceWorkbook({...options,rows:distances(saved)}))
  expect(baseline.issues).toEqual([])
  return {...options,baseline,rows:distances(current).reverse(),ascending:false,coordinates:false,filter:'전체' as const}
}

function check(bytes:Uint8Array){
  const xml=Object.values(unzipSync(bytes)).map(s=>strFromU8(s)).join('')
  expect(xml).not.toMatch(/<f\b|<hyperlink\b|externalLink|TargetMode="External"|vbaProject|내부 경로|125\.67123456|34\.7654321|제외할 속성|중복 지번/i)
  expect(xml).toContain('state="frozen"')
  return xml
}

test('변화 유형을 고르면 지도 번호와 화면 순서를 유지하고 현재 거리표와 별도 형식으로 저장한다',async()=>{
  const input=await fixture()
  const bytes=changeWorkbook({...input,filter:'증가'})
  const xml=check(bytes)
  expect(xml).not.toMatch(/경도|위도|EPSG:4326|127\.1\d{7}|36\.12345678|주소 8/)
  expect(xml).toContain('autoFilter ref="A1:K3"')
  const [sheet,criteria]=await readXlsxFile(bytes)
  expect(sheet.sheet).toBe('거리 변화')
  expect(criteria.sheet).toBe('비교 기준')
  expect(sheet.data[0]).toEqual(['순서','지도 번호','목적지','목적지 주소','직선거리(m)','저장 도로 거리(m)','현재 도로 거리(m)','증감(m)','변화 유형','저장 도로 결과','현재 도로 결과'])
  expect(sheet.data.slice(1).map(r=>[...r.slice(0,3),...r.slice(5)])).toEqual([
    [1,10,place(9).address,1300,1400,100,'증가','연결','연결'],
    [2,1,place(0).address,101.2,301.3,200.1,'증가','연결','연결']
  ])
  expect(criteria.data).toEqual(expect.arrayContaining([['출발지 번호',2],['출발지',start.address],['전체 목적지 수',9],
    ['저장 목적지 수',2],['변화 유형','증가'],['정렬 기준','직선거리'],['정렬 순서','내림차순'],['좌표 저장','제외']]))
  await expect(readDistanceBook(bytes)).rejects.toThrow()
  expect((await readDistanceBook(distanceWorkbook({...input,coordinates:true}))).issues).toEqual([])
})

test('감소와 동일은 숫자로, 연결 전환과 미비교는 거리 차이를 비워 구분한다',async()=>{
  const input=await fixture()
  const bytes=changeWorkbook({...input,coordinates:true})
  expect(check(bytes)).toContain('autoFilter ref="A1:O10"')
  const [sheet,criteria]=await readXlsxFile(bytes)
  expect(sheet.data.slice(1).map(r=>[r[1],...r.slice(5,9)])).toEqual([
    [10,1300,1400,100,'증가'],[9,1200,1200.04,0,'동일'],[8,null,null,null,'미연결 유지'],
    [7,960,960,0,'동일'],[6,null,950,null,'미비교'],[5,900,null,null,'연결 → 미연결'],
    [4,null,700,null,'미연결 → 연결'],[3,600.05,580.7,-19.4,'감소'],[1,101.2,301.3,200.1,'증가']
  ])
  expect(sheet.data[5].slice(9,11)).toEqual(['중단','연결'])
  expect(sheet.data.slice(1).map(row=>row.slice(11))).toEqual(input.rows.map(({place:p})=>[start.lon,start.lat,p.lon,p.lat]))
  expect(criteria.data.flat().join(' ')).toContain('EPSG:4326')
})

test('현재 계산이 중단되거나 실패하면 저장 거리와 사유만 남기고 미연결로 오인하지 않는다',async()=>{
  const input=await fixture()
  const rows=input.rows.map(({place,index,direct})=>({place,index,direct}))
  for(const unavailable of ['중단','계산 불가'] as const){
    const [sheet]=await readXlsxFile(changeWorkbook({...input,rows,unavailable,filter:'미비교'}))
    expect(sheet.data[1].slice(5)).toEqual([1300,null,null,'미비교','연결',unavailable])
    expect(()=>changeWorkbook({...input,rows,unavailable,filter:'연결 → 미연결'})).toThrow()
  }
})

test('검수 오류나 위치·번호 불일치, 조회 중인 거리, 손상된 숨은 행도 내보내지 않는다',async()=>{
  const input=await fixture()
  const {baseline,rows}=input
  const [a,...rest]=rows
  for(const bad of [
    {rows:[]},{rows:[...rest,rest[0]]},{rows:[{...a,index:1},...rest]},
    {rows:[{...a,place:{...a.place,lat:36.9}},...rest]},
    {rows:[{...a,path:path(NaN)},...rest]},{rows:[{...a,path:undefined},...rest]},
    {rows:[{...a,direct:0},...rest]},{start:{...start,lon:127.4}},
    {filter:'변경됨'},{coordinates:'false'},{baseline:{...baseline,coordinates:false}},
    {baseline:{...baseline,issues:['불일치']}},{baseline:{...baseline,rows:[...baseline.rows.slice(1),baseline.rows[1]]}}
  ]){
    expect(()=>changeWorkbook({...input,filter:'감소',...bad} as Parameters<typeof changeWorkbook>[0])).toThrow()
  }
})

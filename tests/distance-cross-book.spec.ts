import {expect,test} from '@playwright/test'
import {strFromU8,unzipSync} from 'fflate'
import readXlsxFile from 'read-excel-file/universal-single-thread'
import {crossErrorWorkbook} from '../src/features/map/crossErrorWorkbook'
import {crossCheckDistances,type CrossReport} from '../src/features/map/distanceCross'
import {straight} from '../src/features/chat/spatial'
import {changeWorkbook} from '../src/features/map/changeWorkbook'
import {readDistanceBook} from '../src/features/map/distanceReader'
import {distanceWorkbook} from '../src/features/map/distanceWorkbook'

const place='=HYPERLINK("예제","공원")'
const address='가람로 & </t><f>1+1</f>'
const matched:CrossReport['rows'][number]={
  number:3,name:'저장하지 않을 장소',address:'일치 주소',status:'일치',reasons:[],lines:[2],
  previousLine:3,currentLine:4,before:'100 m',after:'110 m',kind:'증가',delta:10,
  point:[128.987654,35.987654],pointSource:'이전 거리표'
}
function example():CrossReport{
  return {
    start:'@가람역',filter:'증가',total:4,expected:3,actual:4,coordinateFiles:3,
    issues:['지도 번호 1번 중복 · 3, 4행','=오류 원문'],
    rows:[
      {...matched,number:5,name:place,address,status:'누락',previousLine:5,currentLine:2,lines:[],
        point:[127.123456,36.123456],pointSource:'현재 거리표'},
      {...matched,number:4,name:'버스 정류장',address:'가람로 4',status:'대상 외',previousLine:4,currentLine:5,
        lines:[5],after:'미연결',kind:'연결 → 미연결',delta:undefined,point:undefined,pointSource:undefined},
      {...matched,number:1,name:'보건소',address:'가람로 1',status:'불일치',previousLine:2,currentLine:3,
        lines:[3,4],reasons:['지도 번호 중복','현재 거리·도로 결과'],point:[126.123456,37.123456],pointSource:'변화표'},
      matched
    ]
  }
}
function xml(bytes:Uint8Array){
  return Object.values(unzipSync(bytes)).map(s=>strFromU8(s)).join('')
}

test('오류만 화면 순서대로 저장하고 이전·현재·변화표의 실제 행과 내부 검수 내역을 남긴다',async()=>{
  const report={...example(),filename:'내부파일.xlsx',secret:'추가 속성'}
  const bytes=crossErrorWorkbook(report)
  const text=xml(bytes)
  expect(text).not.toMatch(/<f\b|<hyperlink\b|externalLink|TargetMode="External"|vbaProject|추가 속성|내부파일|저장하지 않을 장소|일치 주소/i)
  expect(text).not.toMatch(/경도|위도|좌표 출처|EPSG:4326|12[67]\.123456|3[67]\.123456|128\.987654/)
  expect(text).toContain('autoFilter ref="A1:L4"')
  const sheets=await readXlsxFile(bytes)
  expect(sheets.map(s=>s.sheet)).toEqual(['교차 검수 오류','검수 요약'])
  const [data,summary]=sheets.map(s=>s.data)
  expect(data[0]).toEqual(['판정','지도 번호','목적지','주소','이전 거리표 행','현재 거리표 행','변화표 행','상세 원인','이전 도로 결과','현재 도로 결과','변화 유형','증감(m)'])
  expect(data.slice(1).map(r=>r.slice(0,7))).toEqual([
    ['누락',5,place,address,5,2,null],
    ['대상 외',4,'버스 정류장','가람로 4',4,5,5],
    ['불일치',1,'보건소','가람로 1',2,3,'3, 4']
  ])
  expect(data[1][7]).toContain('변화표')
  expect(data[2].slice(8)).toEqual(['100 m','미연결','연결 → 미연결',null])
  expect(data[3].slice(7)).toEqual(['지도 번호 중복 · 현재 거리·도로 결과','100 m','110 m','증가',10])
  expect(summary).toEqual(expect.arrayContaining([
    ['출발지',report.start],['변화 유형','증가'],['전체 목적지 수',4],['대조 대상 수',3],['변화표 행 수',4],
    ['오류 행 수',3],['누락',1],['대상 외',1],['불일치',1],['일치',1],['좌표 저장','제외'],['변화표 자체 오류 수',2]
  ]))
  expect(summary.slice(-2).map(r=>r[1])).toEqual(report.issues)
})

test('선택한 경우에만 좌표 출처와 경위도를 넣고 좌표가 없는 오류도 남긴다',async()=>{
  const bytes=crossErrorWorkbook(example(),true)
  expect(xml(bytes)).not.toMatch(/128\.987654|35\.987654/)
  const [sheet,summary]=await readXlsxFile(bytes)
  expect(sheet.data.map(r=>r.slice(-3))).toEqual([
    ['좌표 출처','경도','위도'],['현재 거리표',127.123456,36.123456],
    [null,null,null],['변화표',126.123456,37.123456]
  ])
  expect(summary.data.flat().join(' ')).toContain('EPSG:4326')
})

test('모두 일치하면 내보내지 않고 변화표 자체 오류만 있으면 제목 행과 요약을 저장한다',async()=>{
  const report={...example(),rows:[matched],total:1,expected:1,actual:1,issues:[]}
  expect(()=>crossErrorWorkbook(report)).toThrow()
  const issue='비교 기준 · 전체 목적지 수 불일치'
  const [sheet,summary]=await readXlsxFile(crossErrorWorkbook({...report,issues:[issue]}))
  expect(sheet.data).toHaveLength(1)
  expect(summary.data).toContainEqual(['오류 행 수',0])
  expect(summary.data.flat()).toContain(issue)
})

test('좌표 동의는 참·거짓만 받고 범위를 벗어나거나 출처가 잘못된 좌표는 내보내지 않는다',()=>{
  expect(()=>crossErrorWorkbook(example(),'false' as unknown as boolean)).toThrow()
  for(const change of [{point:[0,37]},{point:[127,NaN]},{pointSource:'임의 파일 경로'}]){
    const report=example()
    Object.assign(report.rows[0],change)
    expect(()=>crossErrorWorkbook(report,true)).toThrow()
  }
})

test('서로 다르게 정렬한 세 파일을 대조해도 원래 행 번호와 증감 0을 보존한다',async()=>{
  const start={address:'출발역',road:'가람로 1',parcel:'',lon:127,lat:36}
  const settings={start,startIndex:1,sort:'direct',ascending:true,coordinates:true} as const
  const rows=(first:number)=>[0,2].map(index=>{
    const place={...start,lon:index?127.002:127.001,address:'공원 '+(index+1)}
    const direct=straight([start.lon,start.lat],[place.lon,place.lat])
    return {index,place,direct,path:{meters:index?300:first,startGap:1,endGap:2}}
  })
  const previous=distanceWorkbook({...settings,rows:rows(150)})
  const current=distanceWorkbook({...settings,rows:rows(150).reverse(),ascending:false,coordinates:false})
  const baseline=await readDistanceBook(previous)
  const changes=changeWorkbook({...settings,baseline,rows:rows(160),filter:'전체',coordinates:false})
  const report=await crossCheckDistances(previous,current,changes)
  const [sheet]=await readXlsxFile(crossErrorWorkbook(report,true))
  expect(sheet.data).toHaveLength(2)
  expect(sheet.data[1].slice(4,7)).toEqual([2,3,2])
  expect(sheet.data[1].slice(10)).toEqual(['동일',0,'이전 거리표',127.001,36])
})

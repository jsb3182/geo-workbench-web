import {expect,test} from '@playwright/test'
import {strFromU8,strToU8,unzipSync,zipSync} from 'fflate'
import {straight} from '../src/features/chat/spatial'
import {changeWorkbook} from '../src/features/map/changeWorkbook'
import {readChangeBook} from '../src/features/map/changeReader'
import {readDistanceBook} from '../src/features/map/distanceReader'
import {distanceWorkbook,type DistanceExport} from '../src/features/map/distanceWorkbook'
import type {ChangeFilter} from '../src/features/map/roadDifference'

const start={address:'<출발역>',road:'가온로 1',parcel:'',lon:127,lat:36}
const points=[0,2,3,4,5,6,7,8,9].map(index=>{
  const place={...start,address:index?'가람역 '+index:'=가람역',lon:127+(index+1)/1000}
  return {index,place,direct:straight([start.lon,start.lat],[place.lon,place.lat])}
})
function distances(values:(number|string)[]):DistanceExport['rows']{
  return points.map((p,i)=>{
    const value=values[i]
    return typeof value==='number'?{...p,path:{meters:value,startGap:0,endGap:1}}:{...p,reason:value}
  })
}
const saved=distanceWorkbook({start,startIndex:1,coordinates:true,sort:'direct',ascending:true,
  rows:distances([100.04,700,980,'미연결',2400,'미연결','중단',1700,1800])})
async function book(filter:ChangeFilter='전체',coordinates=false,road=false){
  const baseline=await readDistanceBook(saved)
  const rows=distances([100.05,600,980,1200,'미연결','미연결',1400,'계산 불가',1900])
  if(road)rows.sort((a,b)=>(b.path?.meters??-1)-(a.path?.meters??-1))
  return changeWorkbook({start,startIndex:1,coordinates,baseline,rows,filter,sort:road?'road':'direct',ascending:!road})
}

// 파일 전체를 다시 생성하지 않고 지정한 시트의 셀 하나만 고친다.
function edit(bytes:Uint8Array,transform:(s:string)=>string,sheet=1){
  const files=unzipSync(bytes),key='xl/worksheets/sheet'+sheet+'.xml'
  const xml=strFromU8(files[key]),next=transform(xml)
  expect(next).not.toBe(xml)
  files[key]=strToU8(next)
  return zipSync(files)
}
function cell(bytes:Uint8Array,ref:string,value:number|string,sheet=1){
  const body=typeof value==='number'?'<v>'+value+'</v>':'<is><t>'+value+'</t></is>'
  const type=typeof value==='string'?' t="inlineStr"':''
  return edit(bytes,s=>s.replace(new RegExp('<c r="'+ref+'"[^>]*>.*?</c>'),'<c r="'+ref+'"'+type+'>'+body+'</c>'),sheet)
}
async function issue(bytes:Uint8Array,line?:number){
  const {issues}=await readChangeBook(bytes)
  expect(issues.length).toBeGreaterThan(0)
  if(line)expect(issues.join('\n')).toContain(line+'행')
}

test('변화 유형으로 추린 목록에서 지도 번호가 건너뛰어도 정상이며 저장 순서와 실제 행을 구분한다',async()=>{
  for(const coordinates of [true,false]){
    const report=await readChangeBook(await book('증가',coordinates))
    expect(report).toMatchObject({total:9,expected:2,filter:'증가',coordinates,issues:[]})
    expect(report.sort).toContain('직선거리')
    expect(report.rows.map(r=>[r.line,r.number])).toEqual([[2,1],[3,10]])
  }
  const road=await readChangeBook(await book('전체',true,true))
  expect(road.issues).toEqual([])
  expect(road.sort).toContain('도로 최단거리')
  expect(road.rows.map(r=>r.number)).toEqual([10,8,5,4,3,1,6,7,9])
})

test('누락·중복·출발지 충돌과 저장 건수, 필터, 정렬 방향의 오류를 찾아낸다',async()=>{
  const bytes=await book('증가')
  await issue(edit(bytes,s=>s.replace(/<row r="2">.*?<\/row>/,'')))
  await issue(cell(bytes,'A3',1))
  await issue(cell(bytes,'B3',1))
  await issue(cell(bytes,'B3',2),3)
  await issue(cell(bytes,'B7',3,2))
  await issue(cell(bytes,'B6',8,2))
  await issue(cell(bytes,'B5','감소',2),2)
  await issue(cell(bytes,'B9','내림차순',2),3)
  await issue(cell(await book('전체',false,true),'B9','오름차순',2))
})

test('증감은 양쪽을 0.1 m로 각각 반올림해 확인하고 동일·미연결·미비교를 구별한다',async()=>{
  const bytes=await book()
  expect((await readChangeBook(bytes)).issues).toEqual([])
  // 100.04 → 100.05는 화면의 100.0 → 100.1로 비교한다.
  await issue(cell(bytes,'H2',0),2)
  await issue(cell(bytes,'H3',100),3)
  await issue(cell(bytes,'H4',''),4)
  await issue(cell(bytes,'I5','증가'),5)
  await issue(cell(bytes,'G6',0),6)
  await issue(cell(bytes,'H7',0),7)
  await issue(cell(bytes,'I8','미연결 → 연결'),8)
  await issue(cell(bytes,'I9','연결 → 미연결'),9)
  await issue(cell(bytes,'J10','미연결'),10)
})

test('좌표를 포함한 표의 출발점·목적지·직선거리와 국내 범위를 대조한다',async()=>{
  const bytes=await book('증가',true)
  await issue(cell(bytes,'L3',128),3)
  await issue(cell(bytes,'O2',0),2)
  await issue(cell(bytes,'N3',127.02),3)
  await issue(cell(bytes,'E2',500),2)
})

test('복원용 기존 거리표, 잘못된 열 제목, 숨은 수식과 외부 연결 파일은 거부한다',async()=>{
  const bytes=await book()
  await expect(readChangeBook(saved)).rejects.toThrow()
  await expect(readChangeBook(cell(bytes,'H1','다른 열'))).rejects.toThrow()
  await expect(readChangeBook(edit(bytes,s=>s.replace('<v>1</v>','<f>1+0</f><v>1</v>')))).rejects.toThrow()
  const files=unzipSync(bytes)
  files['xl/externalLinks/externalLink1.xml']=strToU8('<externalLink/>')
  await expect(readChangeBook(zipSync(files))).rejects.toThrow()
})

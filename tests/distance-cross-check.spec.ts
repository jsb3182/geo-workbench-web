import {expect,test} from '@playwright/test'
import {strFromU8,strToU8,unzipSync,zipSync} from 'fflate'
import {straight} from '../src/features/chat/spatial'
import {readChangeBook} from '../src/features/map/changeReader'
import {changeWorkbook} from '../src/features/map/changeWorkbook'
import {compareRevisions} from '../src/features/map/distanceRevision'
import {crossCheckDistances} from '../src/features/map/distanceCross'
import {readDistanceBook} from '../src/features/map/distanceReader'
import {distanceWorkbook,type DistanceExport} from '../src/features/map/distanceWorkbook'
import type {ChangeFilter} from '../src/features/map/roadDifference'

const start={address:'가람역',road:'가람로 1',parcel:'',lon:127,lat:36}
const points=[0,2,3,4].map(index=>{
  const place={...start,address:'공원 '+(index+1),road:'가람로 '+(index+2),lon:start.lon+(index+1)/1000}
  return {place,index,direct:straight([start.lon,start.lat],[place.lon,place.lat])}
})
function rows(values:(number|string)[]):DistanceExport['rows']{
  return points.map((p,i)=>{
    const value=values[i]
    return typeof value==='number'?{...p,path:{meters:value,startGap:1,endGap:2}}:{...p,reason:value}
  })
}
const settings={start,startIndex:1,sort:'direct',ascending:true,coordinates:true} as const
const before={...settings,rows:rows([150,380,440,770])}
const after=rows([180,370,550,'미연결'])
// 이전은 직선거리 오름차순, 현재는 도로 거리 내림차순으로 저장한다. 미연결은 맨 뒤에 둔다.
async function files(filter:ChangeFilter='증가',coords=[true,true,true],displayed=after){
  const baseline=await readDistanceBook(distanceWorkbook(before))
  const previous=distanceWorkbook({...before,coordinates:coords[0]})
  const current=distanceWorkbook({...settings,coordinates:coords[1],sort:'road',ascending:false,
    rows:[after[2],after[1],after[0],after[3]]})
  const changes=changeWorkbook({...settings,coordinates:coords[2],rows:displayed,baseline,filter})
  return {previous,current,changes}
}
function edit(bytes:Uint8Array,transform:(s:string)=>string,sheet=1){
  const parts=unzipSync(bytes),key='xl/worksheets/sheet'+sheet+'.xml'
  const original=strFromU8(parts[key]),next=transform(original)
  expect(next).not.toBe(original)
  parts[key]=strToU8(next)
  return zipSync(parts)
}
function cell(bytes:Uint8Array,ref:string,value:string|number,sheet=1){
  const body=typeof value==='number'?'><v>'+value+'</v>':' t="inlineStr"><is><t>'+value+'</t></is>'
  return edit(bytes,s=>s.replace(new RegExp('<c r="'+ref+'"[^>]*>.*?</c>'),'<c r="'+ref+'"'+body+'</c>'),sheet)
}

test('세 표의 좌표 옵션과 정렬 순서가 달라도 지도 번호로 선별하고 미연결을 구별한다',async()=>{
  for(const coords of [[true,true,true],[true,false,false],[false,true,false],[false,false,true]]){
    const {previous,current,changes}=await files('증가',coords)
    const result=await crossCheckDistances(previous,current,changes)
    expect(result).toMatchObject({expected:2,actual:2,filter:'증가',issues:[]})
    expect(result.rows.map(r=>[r.number,r.status])).toEqual(expect.arrayContaining([[1,'일치'],[4,'일치']]))
    expect(result.rows).toHaveLength(2)
  }
  const {previous,current,changes}=await files('연결 → 미연결')
  const result=await crossCheckDistances(previous,current,changes)
  expect(result.rows).toMatchObject([{number:5,status:'일치'}])
})

test('변화표에서 행만 지우거나 저장 건수까지 줄여도 누락된 실제 목적지를 찾는다',async()=>{
  const {previous,current,changes}=await files()
  const dropped=edit(changes,s=>s.replace(/<row r="3">.*?<\/row>/,''))
  for(const hidden of [false,true]){
    const bytes=hidden?cell(dropped,'B7',1,2):dropped
    const result=await crossCheckDistances(previous,current,bytes)
    expect(result).toMatchObject({expected:2,actual:1})
    expect(result.issues.length===0).toBe(hidden)
    expect(result.rows.find(r=>r.number===4)).toMatchObject({name:'공원 4',status:'누락'})
  }
})

test('변화표 내부 검사를 통과한 대상 외 장소를 합집합에 남긴다',async()=>{
  const {previous,current,changes}=await files('증가',[true,true,false],rows([180,400,550,'미연결']))
  expect((await readChangeBook(changes)).issues).toEqual([])
  const result=await crossCheckDistances(previous,current,changes)
  expect(result).toMatchObject({expected:2,actual:3,issues:[]})
  expect(result.rows).toHaveLength(3)
  expect(result.rows.find(r=>r.number===3)).toMatchObject({name:'공원 3',status:'대상 외'})
})

test('같은 증감이 나오도록 저장 거리와 현재 거리를 바꿔도 원본과의 불일치를 표시한다',async()=>{
  const {previous,current,changes}=await files()
  const shifted=cell(cell(changes,'F2',151),'G2',181)
  expect((await readChangeBook(shifted)).issues).toEqual([])
  const result=await crossCheckDistances(previous,current,shifted)
  expect(result.issues).toEqual([])
  const row=result.rows.find(r=>r.number===1)
  expect(row?.status).toBe('불일치')
  expect(row?.reasons.length).toBeGreaterThan(0)
  expect(result.rows.find(r=>r.number===4)?.status).toBe('일치')
})

test('원본 오류, 출발지나 지도 번호별 목적지 불일치, 파일 역할 오선택은 대조 전에 거부한다',async()=>{
  const {previous,current,changes}=await files()
  await expect(crossCheckDistances(cell(previous,'B3',1),current,changes)).rejects.toThrow()
  await expect(crossCheckDistances(previous,cell(current,'F2',-1),changes)).rejects.toThrow()
  await expect(crossCheckDistances(previous,cell(current,'B3','다른 역',2),changes)).rejects.toThrow()
  await expect(crossCheckDistances(previous,cell(current,'C3','다른 공원'),changes)).rejects.toThrow()
  await expect(crossCheckDistances(previous,current,cell(changes,'B3','다른 역',2))).rejects.toThrow()
  await expect(crossCheckDistances(changes,current,previous)).rejects.toThrow()
  await expect(crossCheckDistances(previous,current,previous)).rejects.toThrow()
})

test('건수를 0으로 고쳐 모두 지우거나 전체 건수까지 줄여도 원본 번호로 누락을 판단한다',async()=>{
  const {previous,current,changes}=await files()
  const removed=cell(edit(changes,s=>s.replace(/<row r="[23]">.*?<\/row>/g,'')),'B7',0,2)
  const empty=await crossCheckDistances(previous,current,removed)
  expect(empty.rows.map(r=>[r.number,r.status])).toEqual([[1,'누락'],[4,'누락']])
  expect(empty.actual).toBe(0)
  const wrongTotal=await crossCheckDistances(previous,current,cell(changes,'B6',2,2))
  expect(wrongTotal.issues.join(' ')).toContain('전체 목적지 수')
  expect(wrongTotal.rows.filter(r=>r.status==='누락')).toHaveLength(0)
})

test('현재 파일과 변화표에만 있는 위치와 원래 도로 사유도 대조한다',async()=>{
  const {previous,current,changes}=await files('전체',[false,true,true])
  const moved=cell(changes,'N2',127.00099995)
  expect((await readChangeBook(moved)).issues).toEqual([])
  const result=await crossCheckDistances(previous,current,cell(moved,'K5','다른 미연결 사유'))
  expect(result.rows.find(r=>r.number===1)?.status).toBe('불일치')
  expect(result.rows.find(r=>r.number===5)?.status).toBe('불일치')
  const dup=await crossCheckDistances(previous,current,cell(changes,'B3',1))
  expect(dup.rows.find(r=>r.number===1)?.status).toBe('불일치')
  expect(dup.rows.find(r=>r.number===3)?.status).toBe('누락')
})

test('직선거리 원값과 0.1m 저장값을 구별하고 형식이 잘못된 주소를 빈칸으로 보지 않는다',async()=>{
  const {previous,current,changes}=await files()
  const precise=cell(previous,'E2',points[0].direct)
  expect((await readDistanceBook(precise)).issues).toEqual([])
  const normal=await crossCheckDistances(precise,current,changes)
  expect(normal.rows.every(r=>r.status==='일치')).toBe(true)
  const blank=cell(previous,'D2','')
  const empty=cell(current,'D4','')
  const altered=await crossCheckDistances(blank,empty,cell(changes,'D2',123))
  expect(altered.issues.join(' ')).toContain('주소')
  expect(altered.rows.find(r=>r.number===1)?.status).toBe('불일치')
  await expect(crossCheckDistances(cell(previous,'B4',123,2),cell(current,'B4','',2),cell(changes,'B4','',2))).rejects.toThrow()
})

test('오류 위치는 두 원본을 우선하고 좌표가 없으면 검증된 변화표 한 행만 사용한다',async()=>{
  for(const [coords,source] of [
    [[true,true,true],'현재 거리표'],[[true,false,true],'이전 거리표'],[[false,false,true],'변화표'],[[false,false,false],undefined]
  ] as const){
    const {previous,current,changes}=await files('증가',[...coords],rows([180,400,550,'미연결']))
    const result=await crossCheckDistances(previous,current,changes)
    const extra=result.rows.find(r=>r.number===3)!
    expect(extra).toMatchObject({status:'대상 외',previousLine:3,currentLine:3})
    expect(extra.pointSource).toBe(source)
    expect(extra.point).toEqual(source?[points[1].place.lon,points[1].place.lat]:undefined)
    if(source==='변화표'){
      for(const altered of [cell(changes,'C3','다른 장소'),cell(changes,'O3',99),cell(changes,'B4',3)]){
        const problem=(await crossCheckDistances(previous,current,altered)).rows.find(r=>r.number===3)!
        expect(problem.point).toBeUndefined()
        expect(problem.pointSource).toBeUndefined()
      }
    }
  }
})

test('누락은 원본에서 찾고 바뀐 좌표가 들어온 경우에도 원본 위치를 표시한다',async()=>{
  const {previous,current,changes}=await files()
  const dropped=edit(changes,s=>s.replace(/<row r="3">.*?<\/row>/,''))
  const result=await crossCheckDistances(previous,current,cell(dropped,'N2',128))
  const missing=result.rows.find(r=>r.status==='누락')!
  expect(missing).toMatchObject({number:4,previousLine:4,currentLine:2,point:[points[2].place.lon,36],pointSource:'현재 거리표'})
  expect(result.rows.find(r=>r.number===1)).toMatchObject({status:'불일치',point:[points[0].place.lon,36]})
  expect(result.origin).toMatchObject({number:2,point:[127,36]})
})

test('두 거리표에 좌표가 없으면 직선거리가 같아도 변화표의 위치 변경을 별도로 알린다',async()=>{
  const {previous,current,changes}=await files('증가',[false,false,true])
  const faulty=cell(cell(changes,'F2',151),'G2',181)
  const first=await crossCheckDistances(previous,current,faulty)
  const next=await crossCheckDistances(previous,current,cell(changes,'N2',126.999))
  expect(next.issues).toEqual([])
  expect(compareRevisions(first,next).moved).toEqual([1])
  expect(compareRevisions(first,await crossCheckDistances(previous,current,changes)).moved).toEqual([])
})

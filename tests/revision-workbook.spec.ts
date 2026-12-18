import {expect,test} from '@playwright/test'
import {strFromU8,unzipSync} from 'fflate'
import readXlsxFile from 'read-excel-file/universal-single-thread'
import type {CrossReport} from '../src/features/map/distanceCross'
import {revisionWorkbook} from '../src/features/map/revisionWorkbook'

type Row=CrossReport['rows'][number]
const title='=HYPERLINK("예제","목적지")'
function row(number:number,status:Row['status'],lines:number[],...reasons:string[]):Row{
  return {number,name:number===1?title:'공원 '+number,address:'가람로 '+number,status,reasons,lines,
    previousLine:number+1,currentLine:6-number,before:'100 m',after:'110 m',kind:'증가',delta:10,
    point:[127.123456,36.123456],pointSource:'이전 거리표'}
}
function report(rows:Row[],issues:string[]=[]):CrossReport{
  return {start:'@출발',filter:'증가',total:4,expected:3,actual:rows.flatMap(r=>r.lines).length,
    rows,issues,coordinateFiles:1,origin:{number:5,point:[126.987654,35.987654]}}
}
function examples(){
  // 원본에 없는 번호나 출발지 행에는 위치 정보가 섞여 있어도 저장하지 않는다.
  const invalid=(id:number,line:number):Row=>({...row(id,'대상 외',[line],'지도 번호 확인'),
    currentLine:undefined,previousLine:undefined,point:[128.333333,37.333333]})
  const first=report([row(1,'누락',[]),invalid(0,5),row(3,'일치',[3]),
    row(2,'불일치',[2,4],'지도 번호 중복'),row(4,'대상 외',[6])],['번호 오류','=내부 오류'])
  const current=report([invalid(5,2),row(1,'일치',[4]),row(2,'불일치',[3],'목적지 정보'),
    row(3,'누락',[])],['</t><f>1+1</f>'])
  return {first,current}
}
function xml(bytes:Uint8Array){
  return Object.values(unzipSync(bytes)).map(s=>strFromU8(s)).join('')
}

test('네 시트에 지도 번호별 판정과 실제 행, 비교에서 제외한 행, 전후 내부 오류를 구분한다',async()=>{
  const {first,current}=examples()
  const bytes=revisionWorkbook(Object.assign(first,{fileName:'내부파일.xlsx',path:'개인 경로'}),current)
  expect(xml(bytes)).not.toMatch(/경도|위도|좌표 출처|EPSG:4326|\.123456|\.333333|\.987654|내부파일|개인 경로|<f\b|<hyperlink\b|externalLink|TargetMode="External"|vbaProject/i)
  const sheets=await readXlsxFile(bytes)
  expect(sheets.map(s=>s.sheet)).toEqual(['비교 요약','장소별 오류 변화','지도 번호 확인','변화표 내부 오류'])
  const [summary,places,unknown,issues]=sheets.map(s=>s.data)
  expect(summary).toEqual(expect.arrayContaining([
    ['수정 전 판정','확인 필요'],['수정 후 판정','확인 필요'],['수정 전 필터','증가'],['수정 후 필터','증가'],
    ['해소',2],['남음',1],['신규',1],['수정 전 내부 오류',2],['수정 후 내부 오류',1],['좌표 저장','제외']
  ]))
  expect(places[0]).toEqual(['구분','지도 번호','목적지','수정 전 판정·사유','수정 후 판정·사유',
    '수정 전 변화표 행','수정 후 변화표 행','이전 거리표 행','현재 거리표 행','위치 확인'])
  expect(places.slice(1).map(r=>r.slice(0,9))).toEqual([
    ['해소',1,title,'누락','일치',null,4,2,5],
    ['남음',2,'공원 2','불일치 · 지도 번호 중복','불일치 · 목적지 정보','2, 4',3,3,4],
    ['신규',3,'공원 3','일치','누락',3,null,4,3],
    ['해소',4,'공원 4','대상 외','대상 외 행 삭제',6,null,5,2]
  ])
  expect(unknown).toEqual([['구분','변화표 행','지도 번호','목적지','확인 사유'],
    ['수정 전',5,null,'공원 0','지도 번호 확인'],['수정 후',2,5,'공원 5','지도 번호 확인']])
  expect(issues).toEqual([['구분','오류 내용'],['수정 전','번호 오류'],['수정 전','=내부 오류'],['수정 후','</t><f>1+1</f>']])
})

test('좌표를 선택하면 연결된 장소에만 전후 출처와 경위도를 넣고 없는 행을 채우지 않는다',async()=>{
  const {first,current}=examples()
  const bytes=revisionWorkbook(first,current,true)
  expect(xml(bytes)).not.toMatch(/\.333333|\.987654/)
  const [summary,places,unknown]=await readXlsxFile(bytes)
  expect(summary.data.flat().join(' ')).toContain('EPSG:4326')
  expect(places.data[0].slice(-6)).toEqual(['수정 전 좌표 출처','수정 전 경도','수정 전 위도','수정 후 좌표 출처','수정 후 경도','수정 후 위도'])
  expect(places.data[4].slice(-6)).toEqual(['이전 거리표',127.123456,36.123456,null,null,null])
  expect(unknown.data[0]).toHaveLength(5)
})

test('원본 좌표가 없어 변화표 위치만 달라진 장소는 오류 건수와 구분하고 전후 위치를 보존한다',async()=>{
  const moved=(lon:number)=>({...report([{...row(2,'일치',[2]),point:[lon,36],pointSource:'변화표'}]),origin:undefined})
  const [summary,places]=await readXlsxFile(revisionWorkbook(moved(127),moved(127.001),true))
  expect(summary.data).toEqual(expect.arrayContaining([['해소',0],['남음',0],['신규',0],['위치 변경',1]]))
  expect(summary.data.flat().join(' ')).toContain('위치 미검증')
  expect(places.data[1].slice(0,3)).toEqual(['위치 확인',2,'공원 2'])
  expect(places.data[1].slice(-6)).toEqual(['변화표',127,36,'변화표',127.001,36])
})

test('오류가 없는 비교도 요약과 나머지 세 시트의 머리글을 저장한다',async()=>{
  const clean=report([row(1,'일치',[2])])
  const [summary,...details]=await readXlsxFile(revisionWorkbook(clean,clean))
  expect(summary.data).toContainEqual(['수정 후 판정','교차 검수 통과'])
  expect(details.map(s=>s.data.length)).toEqual([1,1,1])
})

test('비교 기준 불일치와 잘못된 좌표 설정·출처·범위를 거부한다',()=>{
  const {first,current}=examples()
  expect(()=>revisionWorkbook(first,{...current,filter:'전체'})).toThrow('같은 필터')
  expect(()=>revisionWorkbook(first,{...current,coordinateFiles:2})).toThrow('좌표 포함')
  expect(()=>revisionWorkbook(first,current,'false' as unknown as boolean)).toThrow()
  for(const change of [{point:[127,0]},{point:[NaN,36]},{pointSource:'외부 경로'}]){
    const bad=examples().first
    Object.assign(bad.rows[0],change)
    expect(()=>revisionWorkbook(bad,current,true)).toThrow()
  }
})

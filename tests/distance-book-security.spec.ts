import {test,expect} from '@playwright/test'
import {strFromU8,strToU8,unzipSync,zipSync} from 'fflate'
import {checkedBook,distanceFileLimit} from '../src/features/table/tableIO'
import {workbook} from '../src/features/table/tableReport'

const book=workbook([
  {title:'거리 비교',rows:[['목적지','=안심'],[1,2]]},
  {title:'비교 기준',rows:[['항목','출발지']]}
])
const parts=unzipSync(book)
const path='xl/worksheets/sheet1.xml'
const xml=strFromU8(parts[path])
const sheet=(content:string)=>zipSync({...parts,[path]:strToU8(content)})
const check=(bytes:Uint8Array)=>checkedBook(bytes,'distance')
function reject(bytes:Uint8Array){
  expect(()=>check(bytes)).toThrow(/[가-힣]/)
}

test('거리표는 수식처럼 보이는 문자열과 M64까지의 정상 참조를 유지한다',()=>{
  const valid=xml.replace('<sheetData>','<dimension ref="A1:M64"/><sheetData>')
    .replace('</sheetData>','<row r="64"><c r="M64"><v>0</v></c></row></sheetData>')
  expect(strFromU8(unzipSync(check(sheet(valid)))[path])).toBe(valid)
  expect(()=>checkedBook(book)).not.toThrow()
  expect(()=>checkedBook(book,true)).not.toThrow()
})

test('거리표 전용 용량·파일 수와 두 시트 제한을 압축 해제 전에 적용한다',()=>{
  reject(new Uint8Array([1,2]))
  reject(new Uint8Array(distanceFileLimit+1))
  reject(zipSync({...parts,'xl/styles.xml':new Uint8Array(4*1024*1024)}))
  reject(zipSync({...parts,...Object.fromEntries(Array.from({length:64},(_,i)=>[i+'.xml',strToU8('<a/>')]))}))
  reject(workbook([{title:'거리 비교',rows:[['항목']]}]))
  reject(zipSync({...parts,'xl/worksheets/sheet3.xml':parts[path]}))
  reject(zipSync({...parts,'xl/../유사.xml':parts[path]}))
})

test('거리표의 숨은 수식·매크로·외부 관계와 문서형 선언을 차단한다',()=>{
  for(const tag of ['<f>1+2</f>','<x:f t="shared"/>','<formula1>1</formula1>'])
    reject(sheet(xml.replace('<v>1</v>',tag+'<v>1</v>')))
  reject(sheet('<!DOCTYPE worksheet>'+xml))
  reject(zipSync({...parts,'xl/vbaProject.bin':strToU8('매크로')}))
  for(const target of ['TargetMode="External" Target="file"','Target="https://example.invalid/"'])
    reject(zipSync({...parts,'xl/worksheets/_rels/sheet1.xml.rels':strToU8('<Relationships><Relationship '+target+'/></Relationships>')}))
})

test('거리표의 과도한 차원과 중복·누락·어긋난 셀 참조를 차단한다',()=>{
  for(const ref of ['A1:XFD1048576','A1:N1','M65','B2:A1','A0:B1'])
    reject(sheet(xml.replace('<sheetData>','<dimension ref="'+ref+'"/><sheetData>')))
  for(const ref of ['A2','B1','N2','B02','B65',''])
    reject(sheet(xml.replace('r="B2"',ref?'r="'+ref+'"':'')))
  reject(sheet(xml.replace('r="B2"','r="B2" r="A2"')))
  reject(sheet(xml.replace('</sheetData>','<row r="2"/></sheetData>')))
  reject(sheet(xml.replace('<row r="2">','<row>')))
})

test('변화표에서만 O열을 허용하고 기존 거리표의 범위와 외부 연결 차단은 유지한다',()=>{
  const checked=(bytes:Uint8Array)=>checkedBook(bytes,'distanceReview')
  const modified=sheet(xml.replace('r="B2"','r="O2"'))
  expect(()=>checked(modified)).toThrow()
  const change=unzipSync(modified)
  const path='xl/workbook.xml'
  change[path]=strToU8(strFromU8(change[path]).replace('거리 비교','거리 변화'))
  const bytes=zipSync(change)
  expect(()=>checked(bytes)).not.toThrow()
  reject(bytes)
  const data='xl/worksheets/sheet1.xml'
  for(const ref of ['P2','O65','XFD1048576']){
    const altered=strFromU8(change[data]).replace('r="O2"','r="'+ref+'"')
    expect(()=>checked(zipSync({...change,[data]:strToU8(altered)}))).toThrow()
  }
  expect(()=>checked(zipSync({...change,'xl/connections.xml':strToU8('<외부/>')}))).toThrow()
  expect(()=>checked(new Uint8Array(distanceFileLimit+1))).toThrow()
})

import {test,expect} from '@playwright/test'
import readXlsxFile from 'read-excel-file/universal-single-thread'
import {strFromU8,unzipSync} from 'fflate'
import {differenceSheet,workbook} from '../src/features/table/tableReport'

const header=['회차','유형','자료','사유','항목','원본 행','순번','화면','파일','회차 비교']

test('검수 차이 엑셀은 원본 번호와 0건을 보존하며 빈칸·문자열을 구분한다',async()=>{
  const row=[2,'지속','GeoPackage','건수 불일치','=1+1 <가> & 나','9007199254740991',1,4,0,'']
  const bytes=differenceSheet([header,row])
  const sheets=await readXlsxFile(bytes)
  expect(sheets.map(s=>s.sheet)).toEqual(['검수 차이'])
  expect(sheets[0].data).toEqual([header,[...row.slice(0,9),null]])
  const parts=unzipSync(bytes)
  const standard=workbook([{
    title:'검수 차이',filter:true,widths:[10,16,16,22,48,21,14,14,14,22],rows:[header,row]
  }])
  expect(parts).toEqual(unzipSync(standard))
  const sheet=strFromU8(parts['xl/worksheets/sheet1.xml'])
  expect(sheet).toContain('state="frozen"')
  expect(sheet).toContain('width="48"')
  expect(sheet).toContain('autoFilter ref="A1:J2"')
  expect(sheet).toContain('=1+1 &lt;가&gt; &amp; 나')
  for(const part of Object.values(parts))expect(strFromU8(part)).not.toMatch(/<f\b|TargetMode="External"/)
})

test('한 번만 순회할 수 있는 전체 차이를 여러 압축 구간에 걸쳐 순서대로 저장한다',async()=>{
  function* entries(){
    yield header
    for(let i=1;i<=2049;i++)yield [1,'신규','도형 없음','중복','원본 '+i+'행',i,i,'','','']
  }
  const bytes=differenceSheet(entries())
  const [sheet]=await readXlsxFile(bytes)
  expect(sheet.data).toHaveLength(2050)
  for(const i of [1,999,1000,1001,1999,2000,2049])expect(sheet.data[i][5]).toBe(i)
  expect(strFromU8(unzipSync(bytes)['xl/worksheets/sheet1.xml'])).toContain('autoFilter ref="A1:J2050"')
})

test('비어 있거나 열 수·셀 길이·숫자가 잘못된 검수 차이는 저장을 중단한다',()=>{
  for(const rows of [[],[header],[header,header.slice(1)],[header,[...header,'추가']],
    [header,[...header.slice(1),NaN]],[header,[...header.slice(1),'가'.repeat(32768)]]]){
    expect(()=>differenceSheet(rows)).toThrow()
  }
})

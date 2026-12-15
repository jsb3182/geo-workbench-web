import {test,expect} from '@playwright/test'
import {strToU8,unzipSync,zipSync} from 'fflate'
import {readTable,reportRows} from '../src/features/table/tableIO'
import {excel,csv} from '../src/features/table/tableReport'
import {joinRow,indexParcels,review,properties} from '../src/features/table/tableJoin'
import {sample} from '../src/core/geo'

test('첫 시트의 빈 행·앞자리 0·19자리 문자 PNU와 시도된 수식을 안전하게 왕복한다',async()=>{
  const pnu=sample[0].properties!.pnu
  const input=[['일련','PNU','메모'],['001',pnu,' =1+1'],['','',''],['003',pnu,'@검토']]
  const bytes=excel(input)
  const data=await readTable('입력.xlsx',bytes)
  expect(data.rows.map(r=>r.cells)).toEqual(input.slice(1))
  const rows=review(data.rows.map(row=>joinRow(row,row.values.PNU,indexParcels(sample,'name'))))
  const output=reportRows(rows.map(properties))
  expect(output.map(r=>r[0])).toEqual(['행 번호','2','3','4'])
  expect(new TextDecoder().decode(csv(output))).toContain("' =1+1")
  const result=excel(output)
  expect(new TextDecoder().decode(unzipSync(result)['xl/worksheets/sheet1.xml'])).not.toContain('<f>')
  const second=await readTable('결과.xlsx',result)
  expect(second.rows[2].values['처리 상태']).toBe('중복')
  expect(second.rows[0].values['메모']).toBe(' =1+1')
})
test('CSV의 따옴표 내부 개행은 한 레코드로 보존하고 내부 빈 행과 공백 열을 구분한다',async()=>{
  const data=await readTable('자료.csv',strToU8('\ufeff번호,주소\r\n001,"가\r\n나"\r\n\r\n003,서울\r\n'))
  expect(data.rows.map(r=>r.line)).toEqual([2,3,4])
  expect(data.rows[1].cells).toEqual(['',''])
  expect(data.rows[0].cells[1]).toContain('나')
  await expect(readTable('중복.csv',strToU8('주소,주소\n1,2'))).rejects.toThrow(/중복/)
})
test('비정상적으로 큰 희소 시트와 매크로, 정밀도가 손실될 수 있는 숫자 PNU를 차단한다',async()=>{
  const pack=unzipSync(excel([['주소'],['문자']]))
  const key='xl/worksheets/sheet1.xml'
  const modify=(value:string)=>zipSync({...pack,[key]:strToU8(new TextDecoder().decode(pack[key]).replace(/<row[^>]*><c[^>]*><is><t xml:space="preserve">문자<\/t><\/is><\/c><\/row>/,value))})
  await expect(readTable('희소.xlsx',modify('<row r="900000"><c r="XFD900000"><v>1</v></c></row>'))).rejects.toThrow(/나눠/)
  await expect(readTable('매크로.xlsx',zipSync({...pack,'xl/vbaProject.bin':strToU8('시험')}))).rejects.toThrow(/매크로/)
  await expect(readTable('숫자.xlsx',modify('<row r="2"><c r="A2"><v>9900010100100040001</v></c></row>'))).rejects.toThrow(/텍스트/)
})

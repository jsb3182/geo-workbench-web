import {test,expect} from '@playwright/test'
import {sample} from '../src/core/geo'
import {indexParcels,joinRow,review,guessColumn,prepareSheet,normalize,lotId,properties} from '../src/features/table/tableJoin'

const pnu=sample[0].properties!.pnu
const input=prepareSheet([['번호','지번주소','행 번호'],['001','수림동 4-1','기존'],['002','수림동  4 – 1'],[],['003','수림동 4-5'],['004','수림동 4-2']])
test('이름 대신 주소 열을 추천하고 빈 행과 중복도 원본 순서대로 한 번씩 집계한다',()=>{
  expect(guessColumn(input.fields)).toBe('지번주소')
  const index=indexParcels(sample,'name')
  const results=review(input.rows.map(row=>joinRow(row,row.cells[1],index)))
  expect(results.map(x=>x.row.line)).toEqual([2,3,4,5,6])
  expect(results.map(x=>x.status)).toEqual(['성공','중복','실패','미일치','성공'])
  expect(results[1].reason).toContain('2행')
  expect(results[1].feature).toBe(sample[0])
  expect(properties(results[0])).toMatchObject({'행 번호':2,'행 번호_원본':'기존',번호:'001',pnu})
  expect(normalize('수림동 4번지')).toBe(normalize('수림동 4'))
  expect(normalize('수림동 4-11')).not.toBe(normalize('수림동 4-1'))
})
test('PNU·산지번·동명이인 필지를 정확히 대조하며 임의로 첫 번째 면을 고르지 않는다',()=>{
  expect(lotId('산 4-1','9900010100')).toBe('9900010100200040001')
  expect(lotId('4','9900010100')).toBe('9900010100100040000')
  for(const value of ['4-1~3','4-1,4-3','-2','0','다른동 4-1'])expect(lotId(value,'9900010100')).toBe('')
  const index=indexParcels([...sample,{...sample[0]}],'name')
  const row=input.rows[0]
  for(const value of [pnu,'수림동 4-1']){
    const [result]=review([joinRow(row,value,index)])
    expect(result.status).toBe('중복')
    expect(result.feature).toBeUndefined()
  }
  expect(joinRow(row,'4-2',index,'9900010100').feature).toBe(sample[1])
  expect(joinRow(row,'4-2',index).feature).toBeUndefined()
  expect(joinRow(row,'9900010100100040002',index).feature).toBe(sample[1])
  expect(joinRow(row,'9.90001010010004E+18',index).status).toBe('실패')
})
test('여러 표기와 서로 다른 주소가 같은 필지를 가리키면 선행 행 번호를 보존한다',()=>{
  const index=indexParcels(sample,'name')
  const values=[pnu,'수림동 4-1','4-1']
  const results=review(values.map((v,i)=>joinRow(input.rows[i],v,index,'9900010100')))
  expect(results.map(r=>r.status)).toEqual(['성공','중복','중복'])
  expect(results[2].reason).toContain('2행')
  expect(()=>prepareSheet([['주소',' 주소 '],['가','나']])).toThrow()
  expect(()=>prepareSheet([['주소'],['가','나']])).toThrow()
  expect(()=>prepareSheet([['주소'],[9900010100100040001]])).toThrow(/텍스트/)
})

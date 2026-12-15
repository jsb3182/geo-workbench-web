import {test,expect} from '@playwright/test'
import readXlsxFile from 'read-excel-file/universal-single-thread'
import {strFromU8,unzipSync} from 'fflate'
import {reviewWorkbook,type ReviewedChange} from '../src/features/review/groupChanges'

const item:ReviewedChange={state:'잔여',kind:'면적 다름',sheet:'선택 필지',beforeRow:2,excelRow:4,row:1,group:2,face:0,review:'미검토'}

test('선택 요약은 전후 상태와 검토 상태를 따로 세고, 같은 오류가 반복돼도 한 줄씩 보존한다',async()=>{
  const [summary,details]=await readXlsxFile(reviewWorkbook([
    item,{...item,review:'검토 완료'},
    {state:'신규',kind:'그룹 다름',sheet:'선택 필지',excelRow:2,row:1234567890123456,review:'보류'},
    {state:'수정 전 확인',kind:'원본 행 번호 오류',sheet:'선택 필지',beforeRow:5,review:'검토 완료'},
    {state:'수정 후 확인',kind:'원본 행 번호 오류',sheet:'선택 필지',excelRow:6,review:'미검토'}
  ]))
  expect(summary.sheet).toBe('선택 요약')
  expect(summary.data).toEqual([['구분','오류 건수'],['선택 합계',5],['잔여',2],['신규',1],
    ['수정 전 확인',1],['수정 후 확인',1],['미검토',2],['검토 완료',2],['보류',1]])
  expect(details.sheet).toBe('선택 오류')
  expect(details.data).toEqual([
    ['상태','오류 유형','비교 시트','수정 전 행','수정 후 행','원본 행','그룹 번호','지도 이동','검토 상태'],
    ['잔여','면적 다름','선택 필지',2,4,1,2,'가능','미검토'],
    ['잔여','면적 다름','선택 필지',2,4,1,2,'가능','검토 완료'],
    ['신규','그룹 다름','선택 필지',null,2,'1234567890123456',null,'불가','보류'],
    ['수정 전 확인','원본 행 번호 오류','선택 필지',5,null,null,null,'불가','검토 완료'],
    ['수정 후 확인','원본 행 번호 오류','선택 필지',null,6,null,null,'불가','미검토']
  ])
})

test('선택 검토표는 좌표·속성값·내부 도형 번호·수식과 외부 연결을 포함하지 않는다',()=>{
  const row={...item,face:314159,label:'=2+2',geometry:{coordinates:[432198,567899]},pnu:'식별자예시'}
  const parts=unzipSync(reviewWorkbook([row]))
  const xml=Object.values(parts).map(s=>strFromU8(s)).join('')
  expect(xml).not.toMatch(/314159|=2\+2|432198|567899|식별자예시|<f\b|TargetMode="External"/)
  expect(xml).toContain('autoFilter ref="A1:I2"')
})

test('선택이 없거나 해결된 오류와 허용하지 않은 상태가 섞이면 저장하지 않는다',()=>{
  expect(()=>reviewWorkbook([])).toThrow()
  for(const field of [{state:'해결'},{state:'잘못된 상태'},{review:'해결'},{review:'constructor'},{review:undefined}]){
    expect(()=>reviewWorkbook([item,{...item,...field} as ReviewedChange])).toThrow()
  }
})

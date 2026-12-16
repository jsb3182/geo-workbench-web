import {expect,test} from '@playwright/test'
import readXlsxFile from 'read-excel-file/universal-single-thread'
import {strFromU8,unzipSync} from 'fflate'
import {selectedHistoryWorkbook} from '../src/features/review/historyWorkbook'
import {selectionSummary} from '../src/features/review/historySummary'
import {parcelHistory} from '../src/features/review/parcelHistory'
import {trackRevision,type HistoryItem} from '../src/features/review/revisionHistory'

const area:HistoryItem={sheet:'선택 필지',kind:'면적 다름',state:'지속',row:2,group:1,face:0,count:2}
const missing:HistoryItem={sheet:'선택 필지',kind:'공간자료 누락',state:'신규',row:99,count:1}
const issue:HistoryItem={sheet:'그룹 비교',kind:'그룹 합계 다름',state:'해결',group:2,count:1}
const tracks=(...steps:HistoryItem[][])=>parcelHistory(steps.map(items=>({
  items,total:0,counts:{지속:0,재발:0,신규:0,해결:0,'확인 필요':0}
})))

test('미리보기와 저장한 회차 요약은 여러 오류·반복 건수·기록 없는 회차까지 일치한다',async()=>{
  const all=tracks([area,{...area,kind:'비율 다름',count:1},missing,issue],[missing],[{...area,state:'재발',count:1}])
  const picked=new Set(all.filter(t=>t.row!==99).reverse())
  const preview=selectionSummary(picked,4)
  expect(preview.map(r=>[r.round,r.groups,r.total])).toEqual([[1,2,4],[2,0,0],[3,1,1],[4,0,0]])
  const [sheet]=await readXlsxFile(selectedHistoryWorkbook([...picked],4))
  expect(sheet.data.slice(1)).toEqual(preview.map(r=>[r.round,r.groups,r.total,
    r.tally.지속,r.tally.재발,r.tally.신규,r.tally.해결,r.tally['확인 필요']]))
})

test('선택 회차 상세의 다섯 유형은 엑셀 열 순서와 일치하고 합계는 변화 건수와 같다',async()=>{
  const all=tracks([area,{...area,state:'재발',kind:'비율 다름',count:3},missing,
    {...issue,count:4},{...issue,kind:'그룹 값 다름',state:'확인 필요',count:5}])
  const preview=selectionSummary(all,2)
  const [sheet]=await readXlsxFile(selectedHistoryWorkbook(all,2))
  expect(sheet.data[0].slice(3)).toEqual(['지속','재발','신규','해결','확인 필요'])
  expect(sheet.data.slice(1)).toEqual([[1,4,15,2,3,1,4,5],[2,0,0,0,0,0,0,0]])
  for(const {round,tally,total} of preview){
    const values=[tally.지속,tally.재발,tally.신규,tally.해결,tally['확인 필요']]
    expect(values).toEqual(sheet.data[round].slice(3))
    expect(values.reduce((a,b)=>a+b,0)).toBe(total)
  }
})

test('미리보기는 20회와 누적 10만 건을 처리하며 범위 밖의 건수와 회차를 거절한다',()=>{
  const one=tracks([area])[0]
  const many={...one,events:Array(100000).fill(one.events[0])}
  const preview=selectionSummary([many],20)
  expect(preview).toHaveLength(20)
  expect(preview[0]).toMatchObject({groups:1,total:200000})
  expect(preview[19]).toMatchObject({groups:0,total:0})
  expect(()=>selectionSummary([many,one],20)).toThrow()
  for(const n of [0,1.5,21,NaN])expect(()=>selectionSummary([one],n)).toThrow()
  expect(()=>selectionSummary([],1)).toThrow()
  expect(()=>selectionSummary(tracks([],[area]),1)).toThrow()
  expect(()=>selectionSummary(tracks([{...area,count:Number.MAX_SAFE_INTEGER},area]),1)).toThrow()
  expect(()=>selectionSummary(tracks([{...area,state:'constructor' as HistoryItem['state']}]),1)).toThrow()
})

test('선택한 묶음만 회차 순으로 저장하고 빈 회차와 한 필지의 여러 유형·반복 건수를 구분한다',async()=>{
  const all=tracks([area,{...area,kind:'비율 다름',count:1},missing,issue],[missing],[{...area,state:'재발',count:1}])
  const [summary,details]=await readXlsxFile(selectedHistoryWorkbook(all.filter(t=>t.row!==99),3))
  expect(summary.sheet).toBe('선택 회차 요약')
  expect(summary.data).toEqual([
    ['회차','기록 항목 수','변화 건수','지속','재발','신규','해결','확인 필요'],
    [1,2,4,3,0,0,1,0],[2,0,0,0,0,0,0,0],[3,1,1,0,1,0,0,0]
  ])
  expect(details.sheet).toBe('선택 오류 이력')
  expect(details.data).toEqual([
    ['회차','변화','오류 유형','건수','비교 시트','원본 행','그룹 번호','지도 이동'],
    [1,'지속','면적 다름',2,'선택 필지',2,1,'가능'],
    [1,'지속','비율 다름',1,'선택 필지',2,1,'가능'],
    [1,'해결','그룹 합계 다름',1,'그룹 비교',null,2,'불가'],
    [3,'재발','면적 다름',1,'선택 필지',2,1,'가능']
  ])
})

test('직전 오류도 확인이 필요할 때 회차별 변화 합계를 현재 오류 수와 구별한다',async()=>{
  const {steps}=trackRevision([area],undefined,[{...area,kind:'엑셀 누락'}])
  const [summary]=await readXlsxFile(selectedHistoryWorkbook(parcelHistory(steps),1))
  expect(steps[0].total).toBe(1)
  expect(summary.data[1]).toEqual([1,1,2,0,0,1,0,1])
})

test('긴 행 번호와 도형 없는 행을 보존하고 도형 연결이 달라지면 모든 회차에서 이동 불가로 표시한다',async()=>{
  const item={...area,row:1234567890123456,label:'=2+2',name:'원본.xlsx',coordinates:[432198,567899]}
  const bytes=selectedHistoryWorkbook(tracks([item,missing],[{...item,face:287652}]),20)
  const [summary,details]=await readXlsxFile(bytes)
  expect(summary.data[20]).toEqual([20,0,0,0,0,0,0,0])
  expect(details.data.slice(1).map(row=>row.slice(5))).toEqual([
    [99,null,'불가'],['1234567890123456',1,'불가'],['1234567890123456',1,'불가']
  ])
  const xml=Object.values(unzipSync(bytes)).map(s=>strFromU8(s)).join('')
  expect(xml).not.toMatch(/=2\+2|원본\.xlsx|432198|567899|287652|<f\b|TargetMode="External"/)
})

test('빈 선택, 잘못된 회차와 연결, 10만 항목 초과, 허용하지 않은 셀은 저장하지 않는다',()=>{
  const [one]=tracks([area])
  expect(()=>selectedHistoryWorkbook([],1)).toThrow()
  for(const n of [0,1.5,21,NaN])expect(()=>selectedHistoryWorkbook([one],n)).toThrow()
  expect(()=>selectedHistoryWorkbook(tracks([],[area]),1)).toThrow()
  expect(()=>selectedHistoryWorkbook([{...one,events:[]}],1)).toThrow()
  expect(()=>selectedHistoryWorkbook([{...one,row:3}],1)).toThrow()
  expect(()=>selectedHistoryWorkbook([{...one,events:Array(100001).fill(one.events[0])}],1)).toThrow()
  for(const patch of [{row:-1},{state:'constructor'},{kind:'=2+2'},{group:9},{count:0},{count:1.5}]){
    const item={...area,...patch} as HistoryItem
    expect(()=>selectedHistoryWorkbook([{...one,events:[{round:1,item}]}],1)).toThrow()
  }
})

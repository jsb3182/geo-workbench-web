import {reportRow,settingFields} from './groupCheck'
import {historyStates,maxHistoryItems,maxRevisions,type Revision} from './revisionHistory'
import {groupNumber,rowNumber} from './savedGroups'
import {workbook} from './tableReport'

// 원본 시트의 셀 내용이 아니라 대조기가 만든 오류 이름만 내보낸다.
const kinds=new Map([
  ['선택 필지',new Set(['원본 행 번호 오류','엑셀 중복','그룹 번호 오류','공간자료 누락','그룹 다름','면적 다름','비율 다름','엑셀 누락'])],
  ['그룹 비교',new Set(['선택 합계 중복','선택 합계 다름','그룹 번호 오류','그룹 번호 중복','그룹 합계 다름','그룹 값 다름','선택 합계 누락','그룹 누락'])],
  ['선택 기준',new Set(['선택 기준 항목 오류','선택 기준 중복',...Object.keys(settingFields),
    ...Object.values(settingFields).map(key=>'선택 기준 누락 · '+key)])]
])

export function historyWorkbook(steps:Revision[]){
  if(!steps.length||steps.length>maxRevisions||steps.reduce((sum,s)=>sum+s.items.length,0)>maxHistoryItems)
    throw Error('저장할 수정 이력의 회차와 항목 수를 확인하세요.')
  const details:(string|number)[][]=[['회차','변화','오류 유형','건수','비교 시트','원본 행','그룹 번호','지도 이동']]
  const summary=steps.map(({total,counts,items},i)=>{
    const tally={지속:0,재발:0,신규:0,해결:0,'확인 필요':0}
    for(const {state,kind,count,sheet,row,group,face} of items){
      if(!historyStates.includes(state)||!kinds.get(sheet)?.has(kind)||!Number.isSafeInteger(count)||count<1||
          (row!==undefined&&!rowNumber(row))||(group!==undefined&&!groupNumber(group)))
        throw Error('수정 이력의 오류 항목을 확인하세요.')
      tally[state]+=count
      details.push([i+1,state,kind,count,sheet,reportRow(row),group??'',face===undefined?'불가':'가능'])
    }
    // 확인 필요에는 직전 회차의 오류도 포함되므로 현재 오류 수와 분리한다.
    const current=tally.지속+tally.재발+tally.신규
    if(!Number.isSafeInteger(total)||total<current||total>current+tally['확인 필요']||
        historyStates.some(s=>counts[s]!==tally[s]))throw Error('수정 이력의 집계를 확인하세요.')
    return [i+1,total,...historyStates.map(s=>tally[s])]
  })
  return workbook([{
    title:'회차 요약',widths:[10,14,12,12,12,12,16],filter:true,rows:[['회차','현재 오류',...historyStates],...summary]
  },{
    title:'오류 이력',widths:[10,16,32,12,16,21,14,14],filter:true,rows:details
  }])
}

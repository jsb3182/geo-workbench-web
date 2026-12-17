import {reportRow,settingFields} from './groupCheck'
import type {HistoryItem,Revision} from './revisionHistory'
import {changeCounts,emptyCounts,historyStates,maxHistoryItems,maxRevisions,selectionSummary} from './historySummary'
import {groupNumber,rowNumber} from './savedGroups'
import {trackTitle,type ChangeSlice,type ParcelTrack} from './parcelHistory'
import {workbook} from '../table/tableReport'

// 원본 시트의 셀 내용이 아니라 대조기가 만든 오류 이름만 내보낸다.
export const kinds=new Map([
  ['선택 필지',new Set(['원본 행 번호 오류','엑셀 중복','그룹 번호 오류','공간자료 누락','그룹 다름','면적 다름','비율 다름','엑셀 누락'])],
  ['그룹 비교',new Set(['선택 합계 중복','선택 합계 다름','그룹 번호 오류','그룹 번호 중복','그룹 합계 다름','그룹 값 다름','선택 합계 누락','그룹 누락'])],
  ['선택 기준',new Set(['선택 기준 항목 오류','선택 기준 중복',...Object.keys(settingFields),
    ...Object.values(settingFields).map(key=>'선택 기준 누락 · '+key)])]
])

const header=['회차','변화','오류 유형','건수','비교 시트','원본 행','그룹 번호','지도 이동']
const widths=[10,16,32,12,16,21,14,14]

function detail(round:number,item:HistoryItem,canJump:boolean){
  const {state,kind,count,sheet,row,group}=item
  if(!historyStates.includes(state)||!kinds.get(sheet)?.has(kind)||!Number.isSafeInteger(count)||count<1||
      (row!==undefined&&!rowNumber(row))||(group!==undefined&&!groupNumber(group)))
    throw Error('수정 이력의 오류 항목을 확인하세요.')
  return [round,state,kind,count,sheet,reportRow(row),group??'',canJump?'가능':'불가']
}

export function historyWorkbook(steps:Revision[]){
  if(!steps.length||steps.length>maxRevisions||steps.reduce((sum,s)=>sum+s.items.length,0)>maxHistoryItems)
    throw Error('저장할 수정 이력의 회차와 항목 수를 확인하세요.')
  const details:(string|number)[][]=[header]
  const summary=steps.map(({total,counts,items},i)=>{
    const tally=emptyCounts()
    for(const item of items){
      details.push(detail(i+1,item,item.face!==undefined))
      tally[item.state]+=item.count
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
    title:'오류 이력',widths,filter:true,rows:details
  }])
}

export function missingHistoryWorkbook(change:ChangeSlice){
  const {round,state,tracks}=change
  const counts=changeCounts(change)
  const details:(string|number)[][]=[header]
  const rows=tracks.map((track,index)=>{
    if(track.face!==undefined)throw Error('도형이 없는 항목만 선택하세요.')
    for(const {item} of track.events)details.push(detail(round,item,false))
    return [round,state,trackTitle(track),counts[index],reportRow(track.row)]
  })
  return workbook([{
    title:'도형 없음',widths:[10,16,48,12,21],filter:true,rows:[['회차','변화','항목','건수','원본 행'],...rows]
  },{
    title:'오류 상세',widths,filter:true,rows:details
  }])
}

export function selectedHistoryWorkbook(tracks:ParcelTrack[],rounds:number){
  const summary=selectionSummary(tracks,rounds).map(({round,groups,total,tally})=>
    [round,groups,total,...historyStates.map(s=>tally[s])])
  const rows=Array.from({length:rounds},():(string|number)[][]=>[])
  for(const {events,face} of tracks){
    for(const {round,item} of events)rows[round-1].push(detail(round,item,face!==undefined))
  }
  return workbook([{
    title:'선택 회차 요약',widths:[10,16,14,12,12,12,12,16],filter:true,
    rows:[['회차','기록 항목 수','변화 건수',...historyStates],...summary]
  },{
    title:'선택 오류 이력',widths,filter:true,rows:[header,...rows.flat()]
  }])
}

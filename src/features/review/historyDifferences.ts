import {differenceReasons,type CheckReport,type DifferenceFilter} from './historyFileCheck'
import type {HistoryState} from './historySummary'
import {reportRow} from './groupCheck'
import {differenceSheet} from '../table/tableReport'

export type DifferenceRequest={reason:DifferenceFilter,page:number}|{downloadDifferences:true}
export type DifferencePage=ReturnType<ReturnType<typeof reviewDifferences>['page']>

// 전체 차이는 워커에만 두고 화면에는 현재 페이지를, 저장에는 필터를 통과한 모든 항목을 전달한다.
export function reviewDifferences(report:CheckReport,round:number,state:HistoryState){
  const {sections,differences}=report
  let reason:DifferenceFilter='',filtered=differences
  const size=5
  function page(filter:DifferenceFilter,index:number){
    if(filter!==''&&!differenceReasons.includes(filter)||!Number.isSafeInteger(index)||index<0)
      throw Error('차이 사유와 페이지를 확인하세요.')
    if(filter!==reason){
      reason=filter
      filtered=reason?differences.filter(d=>d.reason===reason):differences
    }
    const pages=Math.ceil(filtered.length/size)
    const page=Math.min(index,Math.max(0,pages-1))
    return {sections,reason,page,pages,total:differences.length,matches:filtered.length,
      visible:filtered.slice(page*size,(page+1)*size)}
  }
  function* rows(){
    yield ['회차','변화','자료','사유','항목','원본 행','파일 순번','화면 건수','파일 건수','파일 회차·유형']
    for(const d of filtered){
      yield [round,state,d.source,d.reason,d.title,reportRow(d.row),d.position??'',reportRow(d.expected),
        reportRow(d.actual),d.position===undefined?'':d.fileScope??round+'차 '+state]
    }
  }
  function excel(){
    if(!filtered.length)throw Error('저장할 차이가 없습니다.')
    return differenceSheet(rows())
  }
  return {page,excel}
}

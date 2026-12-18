import {blank,checkRows,distanceSheet,integer,invalid,label,meters,type DistanceSheet} from './distanceSheet'
import {compareLimit} from './placeCompare'
import {changeFilters,compareRoad,unavailable} from './roadDifference'

export async function readChangeBook(bytes:Uint8Array,sourceTotal?:number){
  return readChanges(await distanceSheet(bytes,true),sourceTotal)
}

function validResult(status:string,value:unknown){
  if(status!=='연결')return !!status&&blank(value)
  const road=meters(value)
  return !!road&&Number.isSafeInteger(Math.round(road*10))
}

export function readChanges(sheet:DistanceSheet,sourceTotal?:number){
  if(sourceTotal!==undefined&&!integer(sourceTotal,compareLimit-1))invalid()
  const {info,start}=sheet
  const total=info.get('전체 목적지 수'),expected=info.get('저장 목적지 수')
  const filter=changeFilters.find(value=>value===info.get('변화 유형'))
  if(!sheet.changes||!filter||!integer(total,compareLimit-1)||!integer(expected,compareLimit-1,sourceTotal===undefined?1:0))invalid()
  // 교차 검수에서는 변화표의 전체 건수가 수정돼도 유효한 원본 번호를 잃지 않는다.
  const report=checkRows(sheet,sourceTotal??total,expected,filter==='전체',(cells,issue)=>{
    const saved=meters(cells[5]),road=meters(cells[6])
    const delta=typeof cells[7]==='number'&&Number.isFinite(cells[7])?cells[7]:undefined
    const kind=label(cells[8]),before=label(cells[9]),after=label(cells[10])
    const left=validResult(before,cells[5]),right=validResult(after,cells[6])
    if(!left)issue('저장 도로 결과와 거리 불일치')
    if(!right)issue('현재 도로 결과와 거리 불일치')
    if(filter!=='전체'&&kind!==filter)issue('선택한 변화 유형과 불일치')
    if(left&&right){
      const change=compareRoad({status:before,road:saved},road,unavailable(after))
      if(kind!==change.kind)issue('변화 유형 불일치 · 계산 결과 '+change.kind)
      if(change.delta===undefined){
        if(!blank(cells[7]))issue('증감은 두 경로가 모두 연결될 때만 입력합니다.')
      }else if(delta!==change.delta)issue('증감 불일치 · 계산 결과 '+change.delta+'m')
    }
    return {saved,road,delta,kind,before,after}
  })
  if(sourceTotal!==undefined&&total!==sourceTotal)report.issues.push('비교 기준 · 전체 목적지 수 불일치 · 원본 '+sourceTotal+'곳 / 변화표 '+total+'곳')
  if(!expected)report.issues.push('비교 기준 · 저장 목적지 수가 0입니다.')
  if(start.number>total+1)report.issues.push('비교 기준 · 출발지 번호가 전체 범위를 벗어났습니다.')
  if(expected>total||filter==='전체'&&expected!==total)
    report.issues.push('비교 기준 · 전체 목적지 수와 저장 목적지 수 불일치')
  return {...report,total,filter}
}
export type ChangeReport=ReturnType<typeof readChanges>

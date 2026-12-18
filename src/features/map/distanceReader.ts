import {blank,checkRows,distanceSheet,integer,invalid,label,meters,type DistanceSheet,type PlaceRow,type SavedPlace} from './distanceSheet'
import {compareLimit} from './placeCompare'

export type {SavedPlace} from './distanceSheet'
type SavedRow=PlaceRow&{road?:number,status:string}
export type DistanceReport={
  start:SavedPlace,rows:SavedRow[],issues:string[],expected:number,connected:number,
  expectedConnected:number,coordinates:boolean,sort:string
}

export async function readDistanceBook(bytes:Uint8Array):Promise<DistanceReport>{
  return readComparison(await distanceSheet(bytes))
}

export function readComparison(sheet:DistanceSheet):DistanceReport{
  const {info,start}=sheet
  const expected=info.get('목적지 수'),expectedConnected=info.get('도로 연결 수')
  if(sheet.changes||!integer(expected,compareLimit-1)||!integer(expectedConnected,expected,0)||start.number>expected+1)invalid()
  const report=checkRows(sheet,expected,expected,true,(cells,issue)=>{
    const road=meters(cells[5]),status=label(cells[6])
    if(status==='연결'){
      if(!road||meters(cells[7])===undefined||meters(cells[8])===undefined)issue('도로 거리·연결 간격 확인')
    }else if(!status||![cells[5],cells[7],cells[8]].every(blank))issue('도로 결과와 거리 불일치')
    return {road,status}
  })
  const connected=report.rows.filter(r=>r.status==='연결').length
  if(connected!==expectedConnected)report.issues.push('도로 연결 수 불일치 · 기준 '+expectedConnected+'곳 / 실제 '+connected+'곳')
  return {...report,connected,expectedConnected}
}

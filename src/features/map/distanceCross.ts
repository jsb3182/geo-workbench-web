import type {XY} from '../../core/geo'
import {readDistanceBook,type DistanceReport,type SavedPlace} from './distanceReader'
import {readChangeBook,type ChangeReport} from './changeReader'
import type {PlaceRow} from './distanceSheet'
import {compareRoad,unavailable} from './roadDifference'

const priority={'누락':0,'대상 외':1,'불일치':2,'일치':3}
type ResultRow={
  number:number,name:string,address:string,status:keyof typeof priority,reasons:string[],
  lines:number[],before:string,after:string,kind:string,delta?:number
  previousLine?:number,currentLine?:number,point?:XY,pointSource?:'이전 거리표'|'현재 거리표'|'변화표'
}
export type CrossReport={
  start:string,filter:string,total:number,expected:number,actual:number,
  origin?:{number:number,point:XY},
  rows:ResultRow[],issues:string[],coordinateFiles:number
}

// 파일의 정렬이나 파일명은 대조 기준으로 쓰지 않는다. 좌표가 없는 파일은 나머지 속성으로 대조한다.
function samePlace(a:SavedPlace,b:SavedPlace){
  return a.number===b.number&&a.name===b.name&&a.address===b.address&&
    (!a.point||!b.point||a.point.every((n,i)=>Math.abs(n-b.point![i])<1e-10))
}
// 좌표로 직선거리를 검증한 행만 저장할 때와 같은 소수 첫째 자리로 맞춘다.
function direct(row:PlaceRow){
  return row.point&&row.direct!==undefined?Number(row.direct.toFixed(1)):row.direct
}
async function source(bytes:Uint8Array,role:string){
  let report:DistanceReport
  try{report=await readDistanceBook(bytes)}
  catch{throw Error(role+' · 엑셀 저장으로 받은 전체 거리표인지 확인하고 파일 1개 검수로 검사하세요.')}
  if(report.issues.length)throw Error(role+' · '+report.issues[0])
  if(report.rows.some(r=>r.road!==undefined&&!Number.isSafeInteger(Math.round(r.road*10))))
    throw Error(role+' · 도로 거리의 범위를 확인하세요.')
  return report
}
const roadText=(row:DistanceReport['rows'][number])=>row.road===undefined?row.status:row.road+' m'

export async function crossCheckDistances(previous:Uint8Array,current:Uint8Array,changes:Uint8Array):Promise<CrossReport>{
  const before=await source(previous,'이전 거리표')
  const after=await source(current,'현재 거리표')
  if(!samePlace(before.start,after.start))throw Error('이전·현재 거리표의 출발지 번호, 이름, 주소와 좌표가 같은지 확인하세요.')
  if(before.expected!==after.expected)throw Error('이전·현재 거리표의 목적지 수가 다릅니다. 같은 목록에서 저장한 두 파일을 선택하세요.')
  const total=before.expected
  let report:ChangeReport
  try{report=await readChangeBook(changes,total)}
  catch{throw Error('변화표 · 변화표 저장으로 받은 파일인지 확인하고 파일 1개 검수로 검사하세요.')}
  if(!samePlace(before.start,report.start)||!samePlace(after.start,report.start))
    throw Error('변화표의 출발지가 이전·현재 거리표와 다릅니다.')
  const {filter,issues}=report
  const rows:ResultRow[]=[]
  let expected=0
  for(const a of before.rows){
    const b=after.rows.find(row=>row.number===a.number)
    if(!b||!samePlace(a,b)||direct(a)!==direct(b))
      throw Error('이전·현재 거리표의 '+a.number+'번 목적지가 다릅니다. 장소명, 주소, 좌표와 직선거리를 확인하세요.')
    const {kind,delta}=compareRoad(a,b.road,unavailable(b.status))
    const included=filter==='전체'||kind===filter
    if(included)expected++
    const matches=report.rows.filter(row=>row.number===a.number)
    if(!included&&!matches.length)continue
    const reasons:string[]=[]
    if(matches.length>1)reasons.push('지도 번호 중복')
    // 같은 증감이라도 두 원본의 거리와 연결 사유를 각각 대조한다.
    if(matches.length===1){
      const row=matches[0]
      if(!samePlace(a,row)||!samePlace(b,row)||direct(a)!==direct(row))reasons.push('목적지 정보')
      if(row.saved!==a.road||row.before!==a.status)reasons.push('이전 거리·도로 결과')
      if(row.road!==b.road||row.after!==b.status)reasons.push('현재 거리·도로 결과')
      if(row.kind!==kind||row.delta!==delta)reasons.push('유형·증감')
      if(row.invalid&&!reasons.length)reasons.push('변화표 자체 오류')
    }
    const status=!included?'대상 외':!matches.length?'누락':reasons.length?'불일치':'일치'
    // 누락·불일치도 검수한 원본에서 찾는다. 변화표만 좌표가 있으면 장소가 일치하는 유일한 정상 행만 허용한다.
    const match=matches.length===1?matches[0]:undefined
    const fallback=match&&!match.invalid&&samePlace(a,match)&&direct(a)===direct(match)?match.point:undefined
    const point=b.point??a.point??fallback
    rows.push({number:a.number,name:a.name,address:a.address,status,reasons,lines:matches.map(r=>r.line),
      previousLine:a.line,currentLine:b.line,point,
      pointSource:b.point?'현재 거리표':a.point?'이전 거리표':fallback?'변화표':undefined,
      before:roadText(a),after:roadText(b),kind,delta})
  }
  for(const row of report.rows){
    if(row.number&&row.number!==before.start.number)continue
    rows.push({number:row.number,name:row.name,address:row.address,status:'대상 외',lines:[row.line],
      reasons:['지도 번호 확인'],before:'—',after:'—',kind:'원본 대조 불가'})
  }
  rows.sort((a,b)=>priority[a.status]-priority[b.status]||a.number-b.number)
  const origin=after.start.point??before.start.point
  return {start:before.start.name,filter,total,expected,actual:report.rows.length,rows,issues,
    origin:origin?{number:before.start.number,point:origin}:undefined,
    coordinateFiles:[before,after,report].filter(file=>file.coordinates).length}
}

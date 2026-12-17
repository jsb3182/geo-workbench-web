import readXlsxFile from 'read-excel-file/universal-single-thread'
import type {XY} from '../../core/geo'
import {straight} from '../chat/spatial'
import {checkedBook} from '../table/tableIO'
import {coordinateLabel,distanceColumns} from './distanceWorkbook'
import {compareLimit} from './placeCompare'

export type SavedPlace={number:number,name:string,address:string,point?:XY}
type SavedRow=SavedPlace&{order:number,line:number,direct?:number,road?:number,status:string}
export type DistanceReport={
  start:SavedPlace,rows:SavedRow[],issues:string[],expected:number,connected:number,
  expectedConnected:number,coordinates:boolean,sort:string
}
function invalid():never{
  throw Error('거리 비교표에서 저장한 엑셀의 두 시트, 열 제목과 비교 기준을 확인하세요.')
}
function label(value:unknown){
  return typeof value==='string'&&value.length<=512?value.trim():''
}
function integer(value:unknown,max:number,min=1):value is number{
  return typeof value==='number'&&Number.isInteger(value)&&value>=min&&value<=max
}
const blank=(v:unknown)=>v==null||v===''
const meters=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)&&v>=0?v:undefined
function point(lon:unknown,lat:unknown):XY|undefined{
  if(typeof lon==='number'&&typeof lat==='number'&&lon>=124&&lon<=132.5&&lat>=32&&lat<=40)return [lon,lat]
}

export async function readDistanceBook(bytes:Uint8Array):Promise<DistanceReport>{
  const sheets=await readXlsxFile(checkedBook(bytes,'distance'),{trim:false})
  const criteria=sheets.find(s=>s.sheet==='비교 기준')?.data
  const data=sheets.find(s=>s.sheet==='거리 비교')?.data
  if(sheets.length!==2||!criteria?.length||!data?.length||criteria[0].length!==2||
    criteria[0][0]!=='항목'||criteria[0][1]!=='값 또는 계산 방법')invalid()
  const info=new Map<string,unknown>()
  for(const [key,value] of criteria.slice(1)){
    if(blank(key)&&blank(value))continue
    if(!label(key)||info.has(label(key)))invalid()
    info.set(label(key),value)
  }
  const expected=info.get('목적지 수'),expectedConnected=info.get('도로 연결 수'),number=info.get('출발지 번호')
  const name=label(info.get('출발지')),sort=info.get('정렬 기준'),direction=info.get('정렬 순서')
  const coordinates=info.get('좌표 저장')===coordinateLabel
  if(!integer(expected,compareLimit-1)||!integer(expectedConnected,expected,0)||!integer(number,expected+1)||
    !name||!info.has('출발지 주소')||(!coordinates&&info.get('좌표 저장')!=='제외')||
    (sort!=='직선거리'&&sort!=='도로 최단거리')||(direction!=='오름차순'&&direction!=='내림차순'))invalid()
  const columns=distanceColumns(coordinates)
  if(data[0].length!==columns.length||columns.some((c,i)=>c!==data[0][i]))invalid()

  const start:SavedPlace={number,name,address:label(info.get('출발지 주소'))}
  const rows:SavedRow[]=[],issues:string[]=[]
  const places=new Set<string>()
  function repeated(p:SavedPlace){
    const id=p.point+'|'+p.name.replace(/\s+/g,'').toLowerCase()
    if(places.has(id))return true
    places.add(id)
    return false
  }
  data.slice(1).forEach((cells,i)=>{
    if(cells.every(blank))return
    const [order,id,title,address,direct,road,state,from,to,x,y,lon,lat]=cells
    const line=i+2
    const issue=(text:string)=>issues.push(line+'행 · '+text)
    const row:SavedRow={line,order:integer(order,expected)?order:0,number:integer(id,expected+1)?id:0,
      name:label(title),address:label(address),direct:meters(direct),road:meters(road),status:label(state)}
    rows.push(row)
    if(!row.order)issue('순서 누락 또는 범위 오류')
    if(!row.number)issue('지도 번호 누락 또는 범위 오류')
    if(row.number===number)issue('출발지 번호가 목적지에 있습니다.')
    if(!row.name)issue('목적지 이름 확인')
    if(row.direct===undefined)issue('직선거리 확인')
    if(row.status==='연결'){
      if(!row.road||meters(from)===undefined||meters(to)===undefined)issue('도로 거리·연결 간격 확인')
    }else if(!row.status||![road,from,to].every(blank))issue('도로 결과와 거리 불일치')
    if(!coordinates)return
    const origin=point(x,y)
    if(!start.point&&origin){
      start.point=origin
      repeated(start)
    }
    if(!origin||start.point?.[0]!==x||start.point?.[1]!==y)issue('출발지 좌표 누락 또는 불일치')
    row.point=point(lon,lat)
    if(!row.point)issue('목적지 좌표 누락 또는 범위 오류')
    else{
      if(repeated(row))issue('장소 중복')
      // 저장 시 0.1m로 반올림한 오차와 엑셀의 부동소수점 오차를 허용한다.
      if(origin&&row.direct!==undefined&&Math.abs(straight(origin,row.point)-row.direct)>0.051)issue('좌표와 직선거리 불일치')
    }
  })
  const connected=rows.filter(r=>r.status==='연결').length
  if(rows.length!==expected)issues.push('목적지 수 불일치 · 기준 '+expected+'곳 / 실제 '+rows.length+'곳')
  if(connected!==expectedConnected)issues.push('도로 연결 수 불일치 · 기준 '+expectedConnected+'곳 / 실제 '+connected+'곳')
  function check(key:'order'|'number',title:string,n:number){
    const lines=rows.filter(r=>r[key]===n).map(r=>r.line)
    if(!lines.length)issues.push(title+' '+n+'번 누락')
    if(lines.length>1)issues.push(title+' '+n+'번 중복 · '+lines.join(', ')+'행')
  }
  for(let i=1;i<=expected+1;i++){
    if(i<=expected)check('order','순서',i)
    if(i!==number)check('number','지도 번호',i)
  }
  rows.sort((a,b)=>a.order-b.order)
  // 엑셀에서 행을 재정렬해도 저장 순서로 대조한다. 반올림된 동률은 허용한다.
  const key=sort==='직선거리'?'direct':'road'
  for(let i=1;i<rows.length;i++){
    const prev=rows[i-1][key],next=rows[i][key]
    if(next!==undefined&&(prev===undefined||(direction==='오름차순'?prev>next:prev<next)))
      issues.push(rows[i].line+'행 · 정렬 기준과 순서 불일치')
  }
  return {start,rows,issues,expected,connected,expectedConnected,coordinates,sort:sort+' '+direction}
}

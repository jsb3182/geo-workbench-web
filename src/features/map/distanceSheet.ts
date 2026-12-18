import readXlsxFile from 'read-excel-file/universal-single-thread'
import type {XY} from '../../core/geo'
import {straight} from '../chat/spatial'
import {checkedBook} from '../table/tableIO'
import {coordinateLabel,distanceColumns} from './distanceWorkbook'
import {changeColumns} from './changeWorkbook'
import {compareLimit} from './placeCompare'

export type SavedPlace={number:number,name:string,address:string,point?:XY}
export type PlaceRow=SavedPlace&{order:number,line:number,direct?:number,invalid?:boolean}
export function invalid():never{
  throw Error('거리표 또는 변화표의 두 시트, 열 제목과 비교 기준을 확인하세요.')
}
export function label(value:unknown){
  return typeof value==='string'&&value.length<=512?value.trim():''
}
export function integer(value:unknown,max:number,min=1):value is number{
  return typeof value==='number'&&Number.isInteger(value)&&value>=min&&value<=max
}
export const blank=(v:unknown)=>v==null||v===''
export const meters=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)&&v>=0?v:undefined
function point(lon:unknown,lat:unknown):XY|undefined{
  if(typeof lon==='number'&&typeof lat==='number'&&lon>=124&&lon<=132.5&&lat>=32&&lat<=40)return [lon,lat]
}

export async function distanceSheet(bytes:Uint8Array,allowChanges=false){
  const sheets=await readXlsxFile(checkedBook(bytes,allowChanges?'distanceReview':'distance'),{trim:false})
  const changes=allowChanges&&sheets.some(s=>s.sheet==='거리 변화')
  const criteria=sheets.find(s=>s.sheet==='비교 기준')?.data
  const data=sheets.find(s=>s.sheet===(changes?'거리 변화':'거리 비교'))?.data
  if(sheets.length!==2||!criteria?.length||!data?.length||criteria[0].length!==2||
    criteria[0][0]!=='항목'||criteria[0][1]!=='값 또는 계산 방법')invalid()
  const info=new Map<string,unknown>()
  for(const [key,value] of criteria.slice(1)){
    if(blank(key)&&blank(value))continue
    if(!label(key)||info.has(label(key)))invalid()
    info.set(label(key),value)
  }
  const number=info.get('출발지 번호')
  const name=label(info.get('출발지')),sort=info.get('정렬 기준'),direction=info.get('정렬 순서')
  const coordinates=info.get('좌표 저장')===coordinateLabel
  if(!integer(number,compareLimit)||!name||!info.has('출발지 주소')||(!coordinates&&info.get('좌표 저장')!=='제외')||
    (sort!=='직선거리'&&sort!=='도로 최단거리')||(direction!=='오름차순'&&direction!=='내림차순'))invalid()
  const columns=changes?changeColumns(coordinates):distanceColumns(coordinates)
  if(data[0].length!==columns.length||columns.some((c,i)=>c!==data[0][i]))invalid()
  const address=info.get('출발지 주소')
  if(!blank(address)&&!label(address))invalid()
  const start:SavedPlace={number,name,address:label(address)}
  return {changes,data,info,start,sort,direction,coordinates}
}
export type DistanceSheet=Awaited<ReturnType<typeof distanceSheet>>

// 두 양식은 앞 다섯 열과 선택 경위도 열이 같다. 각 도로 결과의 판정만 양식별로 처리한다.
export function checkRows<T extends {road?:number}>(
  sheet:DistanceSheet,total:number,expected:number,all:boolean,
  details:(cells:unknown[],issue:(text:string)=>void)=>T
){
  const {start,data,sort,direction,coordinates}=sheet
  const rows:(PlaceRow&T)[]=[],issues:string[]=[]
  const places=new Set<string>()
  function repeated(p:SavedPlace){
    const id=p.point+'|'+p.name.replace(/\s+/g,'').toLowerCase()
    if(places.has(id))return true
    places.add(id)
    return false
  }
  data.slice(1).forEach((cells,i)=>{
    if(cells.every(blank))return
    const [order,id,title,address,direct]=cells
    const line=i+2
    const row:PlaceRow={line,order:integer(order,expected)?order:0,number:integer(id,total+1)?id:0,
      name:label(title),address:label(address),direct:meters(direct)}
    function issue(text:string){
      row.invalid=true
      issues.push(line+'행 · '+text)
    }
    if(!row.order)issue('순서 누락 또는 범위 오류')
    if(!row.number)issue('지도 번호 누락 또는 범위 오류')
    if(row.number===start.number)issue('출발지 번호가 목적지에 있습니다.')
    if(!row.name)issue('목적지 이름 확인')
    if(!blank(address)&&!row.address)issue('목적지 주소 형식 확인')
    if(row.direct===undefined)issue('직선거리 확인')
    rows.push(Object.assign(row,details(cells,issue)))
    if(!coordinates)return
    const [x,y,lon,lat]=cells.slice(-4)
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
  if(rows.length!==expected)issues.push('목적지 수 불일치 · 기준 '+expected+'곳 / 실제 '+rows.length+'곳')
  function check(key:'order'|'number',title:string,n:number){
    const matches=rows.filter(r=>r[key]===n)
    if(!matches.length&&(all||key==='order'))issues.push(title+' '+n+'번 누락')
    if(matches.length>1){
      for(const row of matches)row.invalid=true
      issues.push(title+' '+n+'번 중복 · '+matches.map(r=>r.line).join(', ')+'행')
    }
  }
  // 선별 결과의 지도 번호에는 공백이 허용되지만 저장 순서는 항상 연속이다.
  for(let i=1;i<=expected;i++)check('order','순서',i)
  for(let i=1;i<=total+1;i++)if(i!==start.number)check('number','지도 번호',i)
  rows.sort((a,b)=>a.order-b.order)
  // 실제 엑셀 행과 저장 순서를 구분한다. 동률은 허용하고 미연결은 맨 뒤에 둔다.
  const key=sort==='직선거리'?'direct':'road'
  for(let i=1;i<rows.length;i++){
    const prev=rows[i-1][key],next=rows[i][key]
    if(next!==undefined&&(prev===undefined||(direction==='오름차순'?prev>next:prev<next))){
      rows[i].invalid=true
      issues.push(rows[i].line+'행 · 정렬 기준과 순서 불일치')
    }
  }
  return {start,rows,issues,expected,coordinates,sort:sort+' '+direction}
}

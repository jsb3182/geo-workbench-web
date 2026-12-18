import {straight} from '../chat/spatial'
import {workbook} from '../table/tableReport'
import type {DistanceReport,SavedPlace} from './distanceReader'
import {coordinateLabel,type DistanceExport} from './distanceWorkbook'
import {compareLimit} from './placeCompare'
import {changeFilters,compareRoad,unavailable as missingResult,type ChangeFilter} from './roadDifference'

type Options=DistanceExport&{baseline:DistanceReport,filter:ChangeFilter}
const headings=['순서','지도 번호','목적지','목적지 주소','직선거리(m)','저장 도로 거리(m)','현재 도로 거리(m)','증감(m)','변화 유형','저장 도로 결과','현재 도로 결과']
export const changeColumns=(coordinates:boolean)=>coordinates?[...headings,'출발지 경도','출발지 위도','목적지 경도','목적지 위도']:headings
const valid=(n:number)=>Number.isFinite(n)&&n>=0
function invalid():never{throw Error('검수한 거리표와 현재 비교 목록의 장소·번호·거리를 확인하세요.')}

function match(saved:SavedPlace,place:Options['start'],number:number){
  const {lon,lat}=place
  if(number!==saved.number||!saved.point||lon!==saved.point[0]||lat!==saved.point[1]||
    !Number.isFinite(lon)||!Number.isFinite(lat)||lon<124||lon>132.5||lat<32||lat>40||
    !saved.name||saved.name!==place.address||saved.address!==(place.road||place.parcel||''))invalid()
}

function checkRoad(status:string|undefined,meters:number|undefined):asserts status is string{
  if(typeof status!=='string'||!status.trim()||status.length>512)invalid()
  if(status==='연결'){
    if(meters===undefined||!valid(meters)||!meters)invalid()
  }else if(meters!==undefined)invalid()
}

// 비교용 파일만 현재 필터를 적용한다. 복원용 원본과 현재 거리표는 바꾸지 않는다.
export function changeWorkbook({start,startIndex,rows,baseline,sort,ascending,coordinates,filter,unavailable}:Options){
  const indexes=[startIndex,...rows.map(r=>r.index)]
  if(!rows.length||rows.length>=compareLimit||baseline.issues.length||!baseline.coordinates||
    rows.length!==baseline.expected||rows.length!==baseline.rows.length||
    new Set(indexes).size!==indexes.length||indexes.some(i=>!Number.isInteger(i)||i<0||i>=indexes.length)||
    !changeFilters.includes(filter)||typeof coordinates!=='boolean'||typeof ascending!=='boolean'||
    !['direct','road'].includes(sort)||unavailable!==undefined&&!['중단','계산 불가'].includes(unavailable))invalid()
  match(baseline.start,start,startIndex+1)
  const savedRows=new Map(baseline.rows.map(row=>[row.number,row]))
  if(baseline.connected!==baseline.expectedConnected||baseline.rows.filter(r=>r.status==='연결').length!==baseline.connected)invalid()

  // 필터 밖의 목적지까지 먼저 확인한다. 정렬된 행 위치 대신 지도 번호로 대조한다.
  const changes=rows.map(row=>{
    const {index,place,direct,path,reason}=row
    const saved=savedRows.get(index+1)
    if(!saved)invalid()
    match(saved,place,index+1)
    const status=path?'연결':unavailable||reason
    checkRoad(saved.status,saved.road)
    checkRoad(status,path?.meters)
    if(path&&(unavailable||reason||!valid(path.startGap)||!valid(path.endGap)))invalid()
    if(!valid(direct)||saved.direct===undefined||!valid(saved.direct)||Math.abs(direct-saved.direct)>0.051||
      Math.abs(direct-straight([start.lon,start.lat],[place.lon,place.lat]))>0.051)invalid()
    const change=compareRoad(saved,path?.meters,missingResult(status))
    return {row,saved,status,change}
  })
  const visible=changes.filter(c=>filter==='전체'||c.change.kind===filter)
  if(!visible.length)throw Error('선택한 변화 유형에 해당하는 목적지가 없습니다.')

  const widths=[9,13,30,42,18,22,22,18,23,44,44]
  const header=changeColumns(coordinates)
  if(coordinates)widths.push(21,21,21,21)
  const data=visible.map(({row,saved,status,change},i)=>[
    i+1,saved.number,saved.name,saved.address,Number(row.direct.toFixed(1)),saved.road??'',row.path?.meters??'',
    change.delta??'',change.kind,saved.status,status,...(coordinates?[start.lon,start.lat,row.place.lon,row.place.lat]:[])
  ])
  return workbook([{
    title:'거리 변화',widths,filter:true,rows:[header,...data]
  },{
    title:'비교 기준',widths:[24,88],rows:[
      ['항목','값 또는 계산 방법'],
      ['출발지 번호',baseline.start.number],['출발지',baseline.start.name],['출발지 주소',baseline.start.address],
      ['변화 유형',filter],['전체 목적지 수',rows.length],['저장 목적지 수',visible.length],
      ['정렬 기준',sort==='road'?'도로 최단거리':'직선거리'],['정렬 순서',ascending?'오름차순':'내림차순'],
      ['좌표 저장',coordinates?coordinateLabel:'제외'],
      ['비교 범위','복원한 출발지에서 선택한 유형의 목적지까지 비교합니다. 지도 번호는 원래 번호입니다.'],
      ['증감(m)','원래 거리 값은 유지합니다. 증감은 두 거리를 각각 0.1m 단위로 반올림한 후 현재 거리에서 저장 거리를 뺀 값입니다. 양쪽 모두 연결되어야 계산합니다.'],
      ['미비교','계산을 중단했거나 계산할 수 없던 항목입니다. 도로가 연결되지 않은 경우와 구분합니다.'],
      ['도로 거리','자동차 도로망의 최단거리입니다. 양 끝의 연결 간격, 회전 제한, 실시간 교통은 제외합니다.'],
      ['자료 출처','장소 · 국토교통부 브이월드 / 도로망 · © OpenStreetMap contributors (ODbL)'],
      ['다시 불러오기','이 파일은 변화 검토용입니다. 복원하려면 좌표를 포함한 거리 비교표를 따로 저장하세요.']
    ]
  }])
}

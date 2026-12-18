import {workbook} from '../table/tableReport'
import type {CrossReport} from './distanceCross'
import {coordinateLabel} from './distanceWorkbook'

type Row=CrossReport['rows'][number]
const headings=['판정','지도 번호','목적지','주소','이전 거리표 행','현재 거리표 행','변화표 행','상세 원인','이전 도로 결과','현재 도로 결과','변화 유형','증감(m)']

export function reportLocation(row?:Row){
  if(!row?.point)return ['','','']
  const {point,pointSource}=row
  const [lon,lat]=point
  if(!pointSource||!['이전 거리표','현재 거리표','변화표'].includes(pointSource)||
    !Number.isFinite(lon)||!Number.isFinite(lat)||lon<124||lon>132.5||lat<32||lat>40)
    throw Error('오류 장소의 좌표와 출처를 확인하세요.')
  return [pointSource,lon,lat]
}

function reason(row:Row){
  if(row.reasons.length)return row.reasons.join(' · ')
  if(row.status==='누락')return '대조 대상이 변화표에 없습니다.'
  if(row.status==='대상 외')return '선택한 변화 유형에 해당하지 않습니다.'
  return '원본과 변화표의 값을 확인하세요.'
}

export function crossErrorWorkbook(report:CrossReport,coordinates=false):Uint8Array{
  const {rows,issues}=report
  const errors=rows.filter(r=>r.status!=='일치')
  if(!errors.length&&!issues.length)throw Error('저장할 교차 검수 오류가 없습니다.')
  if(typeof coordinates!=='boolean')throw Error('좌표 저장 여부를 확인하세요.')
  const count=(status:Row['status'])=>rows.filter(r=>r.status===status).length
  const header=[...headings],widths=[13,13,30,44,18,18,16,54,24,24,23,16]
  if(coordinates){
    header.push('좌표 출처','경도','위도')
    widths.push(18,21,21)
  }

  // 변화표에서 같은 지도 번호가 반복되면 한 오류에 해당 행 번호를 모두 기록한다.
  const data=errors.map(r=>[
    r.status,r.number||'',r.name,r.address,r.previousLine??'',r.currentLine??'',
    r.lines.length===1?r.lines[0]:r.lines.join(', '),reason(r),r.before,r.after,r.kind,r.delta??'',
    ...(coordinates?reportLocation(r):[])
  ])
  return workbook([{
    title:'교차 검수 오류',widths,filter:true,rows:[header,...data]
  },{
    title:'검수 요약',widths:[25,93],rows:[
      ['항목','값 또는 검수 기준'],
      ['출발지',report.start],['변화 유형',report.filter],['전체 목적지 수',report.total],
      ['대조 대상 수',report.expected],['변화표 행 수',report.actual],['오류 행 수',errors.length],
      ['누락',count('누락')],['대상 외',count('대상 외')],['불일치',count('불일치')],['일치',count('일치')],
      ['좌표 저장',coordinates?coordinateLabel:'제외'],
      ['대조 기준','이전·현재 거리표의 지도 번호별로 변화 유형을 계산하고 선택한 유형의 목적지를 변화표와 대조합니다.'],
      ['도로 결과','두 거리표의 도로 거리(m) 또는 연결되지 않은 사유입니다.'],
      ['증감(m)','두 거리를 각각 소수 첫째 자리로 반올림한 뒤 현재 거리에서 이전 거리를 뺀 값입니다.'],
      ['자료 출처','장소 · 국토교통부 브이월드 / 도로망 · © OpenStreetMap contributors (ODbL)'],
      ['행 번호','각 파일의 실제 엑셀 행 번호입니다. 같은 지도 번호가 중복된 변화표 행은 쉼표로 구분합니다.'],
      ['변화표 자체 오류 수',issues.length],
      ...issues.map((text,i)=>['자체 오류 '+(i+1),text])
    ]
  }])
}

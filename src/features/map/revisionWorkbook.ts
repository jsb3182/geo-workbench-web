import {workbook} from '../table/tableReport'
import type {CrossReport} from './distanceCross'
import {reportLocation} from './crossErrorWorkbook'
import {compareRevisions} from './distanceRevision'
import {coordinateLabel} from './distanceWorkbook'

type Row=CrossReport['rows'][number]
const linked=(r:Row)=>r.previousLine!==undefined&&r.currentLine!==undefined
const place=(report:CrossReport,id:number)=>report.rows.find(r=>linked(r)&&r.number===id)
const lines=(r?:Row)=>r?.lines.length===1?r.lines[0]:r?.lines.join(', ')??''

function verdict(report:CrossReport){
  if(report.issues.length||report.rows.some(r=>r.status!=='일치'))return '확인 필요'
  return !report.origin&&report.coordinateFiles===1?'교차 검수 통과 · 위치 미검증':'교차 검수 통과'
}

// 번호가 잘못된 행은 지도 번호로 묶지 않는다. 엑셀 행별로 기록하고 좌표는 내보내지 않는다.
function unmatched(report:CrossReport,side:string,excluded:number[]){
  return excluded.map(line=>{
    const row=report.rows.find(r=>!linked(r)&&r.lines.includes(line))
    return [side,line,row?.number||'',row?.name??'',row?.reasons.join(' · ')||'지도 번호 확인']
  })
}

export function revisionWorkbook(first:CrossReport,current:CrossReport,coordinates=false):Uint8Array{
  if(typeof coordinates!=='boolean')throw Error('좌표 저장 여부를 확인하세요.')
  const {rows,moved,unmatchedBefore,unmatchedAfter,previousIssues}=compareRevisions(first,current)
  const count=(state:string)=>rows.filter(r=>r.state===state).length
  const headings=['구분','지도 번호','목적지','수정 전 판정·사유','수정 후 판정·사유','수정 전 변화표 행','수정 후 변화표 행','이전 거리표 행','현재 거리표 행','위치 확인']
  const widths=[15,14,32,48,48,22,22,19,19,25]
  if(coordinates){
    for(const side of ['수정 전','수정 후']){
      headings.push(side+' 좌표 출처',side+' 경도',side+' 위도')
      widths.push(22,21,21)
    }
  }
  // 오류 없이 위치만 달라진 장소도 한 번만 기록한다. 오류 집계는 교차 검수 결과를 그대로 쓴다.
  const numbers=[...new Set([...rows.map(r=>r.number),...moved])].sort((a,b)=>a-b)
  const places=numbers.map(number=>{
    const change=rows.find(r=>r.number===number)
    const a=place(first,number),b=place(current,number)
    const source=b??a!
    return [
      change?.state??'위치 확인',number,source.name,change?.before??'일치',change?.after??'일치',
      lines(a),lines(b),source.previousLine!,source.currentLine!,
      moved.includes(number)?'변화표 위치 변경':current.origin?'원본 좌표 있음':'위치 미검증',
      ...(coordinates?[...reportLocation(a),...reportLocation(b)]:[])
    ]
  })

  return workbook([{
    title:'비교 요약',widths:[28,95],rows:[
      ['항목','값 또는 검수 기준'],['출발지',current.start],
      ['수정 전 판정',verdict(first)],['수정 후 판정',verdict(current)],
      ['수정 전 필터',first.filter],['수정 후 필터',current.filter],
      ['전체 목적지 수',current.total],['대조 대상 수',current.expected],
      ['수정 전 변화표 행 수',first.actual],['수정 후 변화표 행 수',current.actual],
      ['해소',count('해소')],['남음',count('남음')],['신규',count('신규')],
      ['수정 전 지도 번호 확인',unmatchedBefore.length],['수정 후 지도 번호 확인',unmatchedAfter.length],
      ['수정 전 내부 오류',previousIssues.length],['수정 후 내부 오류',current.issues.length],
      ['위치 변경',moved.length],['좌표 저장',coordinates?coordinateLabel:'제외'],
      ['장소별 판정','같은 지도 번호로 대조합니다. 오류의 사유가 바뀌어도 계속 오류가 있으면 남음으로 표시합니다.'],
      ['지도 번호 확인','원본에 연결되지 않는 행은 장소별 집계에서 제외합니다. 지도 번호 확인 시트에서 각 행을 확인하세요.'],
      ['내부 오류','변화표 내부 오류 시트에 수정 전후 파일별 오류를 모두 기록합니다.'],
      ['위치 확인',current.origin?'위치가 다른 경우 원본 거리표의 목적지 정보를 확인하세요.':'두 거리표에 좌표가 없어 실제 위치를 확인할 수 없습니다.'],
      ['자료 출처','장소 · 국토교통부 브이월드 / 도로망 · © OpenStreetMap contributors (ODbL)']
    ]
  },{
    title:'장소별 오류 변화',widths,filter:true,rows:[headings,...places]
  },{
    title:'지도 번호 확인',widths:[15,17,14,32,52],filter:true,rows:[
      ['구분','변화표 행','지도 번호','목적지','확인 사유'],
      ...unmatched(first,'수정 전',unmatchedBefore),...unmatched(current,'수정 후',unmatchedAfter)
    ]
  },{
    title:'변화표 내부 오류',widths:[15,95],filter:true,rows:[
      ['구분','오류 내용'],...previousIssues.map(text=>['수정 전',text]),...current.issues.map(text=>['수정 후',text])
    ]
  }])
}

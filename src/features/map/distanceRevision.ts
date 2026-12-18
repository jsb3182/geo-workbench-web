import type {CrossReport} from './distanceCross'

type Row=CrossReport['rows'][number]
export type RevisionReport={
  rows:{number:number,name:string,state:'해소'|'남음'|'신규',before:string,after:string}[]
  moved:number[],unmatchedBefore:number[],unmatchedAfter:number[],previousIssues:string[]
}

function indexRows(report:CrossReport){
  const places=new Map<number,Row>(),unmatched:number[]=[]
  for(const row of report.rows){
    // 좌표가 없는 파일에서도 출발지와 잘못된 번호는 원본 행이 없어 구분할 수 있다.
    if(row.previousLine===undefined||row.currentLine===undefined)unmatched.push(...row.lines)
    else places.set(row.number,row)
  }
  return {places,unmatched:unmatched.sort((a,b)=>a-b)}
}

const verdict=(row:Row)=>[row.status,...row.reasons].join(' · ')

export function compareRevisions(first:CrossReport,current:CrossReport):RevisionReport{
  if(first.filter!==current.filter)throw Error('수정 전후 변화표를 같은 필터로 저장한 뒤 다시 선택하세요.')
  // 두 거리표는 그대로이므로 좌표 파일 수의 차이는 변화표의 검증 범위가 바뀌었다는 뜻이다.
  if(first.coordinateFiles!==current.coordinateFiles)throw Error('첫 변화표와 좌표 포함 설정이 같은 파일을 선택하세요.')
  const previous=indexRows(first),next=indexRows(current)
  const rows:RevisionReport['rows']=[],moved:number[]=[]
  // 누락은 원본에 대응하는 검수 행이 남는다. 필터 밖의 행은 삭제하면 검수 목록에서도 사라진다.
  for(const [number,{name}] of new Map([...previous.places,...next.places])){
    const a=previous.places.get(number),b=next.places.get(number)
    // 두 거리표에 좌표가 없으면 같은 직선거리만으로는 실제 위치를 판정할 수 없다.
    if(a?.pointSource==='변화표'&&b?.pointSource==='변화표'&&a.point&&b.point&&
      (Math.abs(a.point[0]-b.point[0])>1e-10||Math.abs(a.point[1]-b.point[1])>1e-10))moved.push(number)
    const hadError=a&&a.status!=='일치',hasError=b&&b.status!=='일치'
    if(!hadError&&!hasError)continue
    rows.push({number,name,state:!hadError?'신규':hasError?'남음':'해소',
      before:a?verdict(a):'행 없음',after:b?verdict(b):'대상 외 행 삭제'})
  }
  rows.sort((a,b)=>a.number-b.number)
  return {rows,moved:moved.sort((a,b)=>a-b),unmatchedBefore:previous.unmatched,unmatchedAfter:next.unmatched,previousIssues:[...first.issues]}
}

import {reportRow,settingFields,type GroupIssue} from './groupCheck'
import {workbook} from '../table/tableReport'

export type ChangeState='잔여'|'신규'|'해결'|'수정 전 확인'|'수정 후 확인'
export type Change=GroupIssue&{state:ChangeState,beforeRow?:number}
export type GroupChanges={before:number,after:number,changes:Change[],counts:Record<ChangeState,number>}

// 화면 순서, 엑셀 행 번호, 속성값은 연결 기준이 아니다.
function key(issue:GroupIssue){
  const {sheet,kind,row,group}=issue
  if(sheet==='선택 필지'&&row===undefined)return
  if(sheet==='그룹 비교'&&group===undefined&&!kind.startsWith('선택 합계'))return
  if(sheet==='선택 기준'&&(kind==='선택 기준 항목 오류'||kind==='선택 기준 중복'))return
  return sheet+'|'+(row??group??'')+'|'+kind
}

// 누락으로 수치를 확인하지 못한 경우에는 오류가 해결됐다고 단정하지 않는다.
function unavailable(issues:Iterable<GroupIssue>){
  const rows=new Set<number>(),invalidGroups=new Set<number>()
  const groups=new Set<number>(),settings=new Set<string>()
  let totalMissing=false
  for(const issue of issues){
    if(issue.kind==='엑셀 누락'&&issue.row)rows.add(issue.row)
    if(issue.kind==='그룹 번호 오류'&&issue.row)invalidGroups.add(issue.row)
    if(issue.kind==='그룹 누락'&&issue.group)groups.add(issue.group)
    if(issue.kind==='선택 합계 누락')totalMissing=true
    if(issue.kind.startsWith('선택 기준 누락 · '))settings.add(issue.kind.slice('선택 기준 누락 · '.length))
  }
  return (i:GroupIssue)=>{
    if(i.sheet==='선택 필지')return i.row===undefined||rows.has(i.row)||
      (i.kind==='그룹 다름'&&invalidGroups.has(i.row))
    if(i.sheet==='선택 기준')return settings.has(settingFields[i.kind])
    return i.group===undefined?totalMissing:groups.has(i.group)
  }
}

export {key as issueKey,unavailable}

export function compareIssues(before:GroupIssue[],after:GroupIssue[]):GroupChanges{
  const changes:Change[]=[]
  const counts:GroupChanges['counts']={잔여:0,신규:0,해결:0,'수정 전 확인':0,'수정 후 확인':0}
  const record=(issue:GroupIssue,state:ChangeState,beforeRow?:number)=>{
    counts[state]++
    changes.push({...issue,state,beforeRow})
  }
  const absentBefore=unavailable(before),absentAfter=unavailable(after)
  const positions=new Map<string,number[]>()
  const paired=new Uint8Array(before.length)
  // 뒤에서 넣고 앞 순서대로 한 번만 꺼낸다. 반복 오류도 건수 차이를 보존한다.
  for(let i=before.length-1;i>=0;i--){
    const id=key(before[i])
    if(!id)continue
    const list=positions.get(id)
    if(list)list.push(i)
    else positions.set(id,[i])
  }
  for(const issue of after){
    const id=key(issue)
    const i=id?positions.get(id)?.pop():undefined
    if(i!==undefined){
      paired[i]=1
      record(issue,'잔여',before[i].excelRow)
    }else record(issue,!id||absentBefore(issue)?'수정 후 확인':'신규')
  }
  for(const [i,issue] of before.entries()){
    if(paired[i])continue
    const state=!key(issue)||absentAfter(issue)?'수정 전 확인':'해결'
    record({...issue,excelRow:undefined},state,issue.excelRow)
  }
  return {before:before.length,after:after.length,changes,counts}
}

const changeHeaders=['상태','오류 유형','비교 시트','수정 전 행','수정 후 행','원본 행','그룹 번호','지도 이동']
const changeWidths=[18,30,16,16,16,21,14,14]
function changeRow(i:Change){
  return [i.state,i.kind,i.sheet,i.beforeRow??'',i.excelRow??'',reportRow(i.row),i.group??'',i.face===undefined?'불가':'가능']
}

export function changeWorkbook({before,after,counts,changes}:GroupChanges){
  return workbook([{
    title:'전후 요약',widths:[22,15],
    rows:[['구분','오류 건수'],['수정 전',before],['수정 후',after],...Object.entries(counts)]
  },{
    title:'전후 오류',widths:changeWidths,filter:true,
    rows:[changeHeaders,...changes.map(changeRow)]
  }])
}

export type ReviewStatus='미검토'|'검토 완료'|'보류'
export type ReviewedChange=Change&{review:ReviewStatus}

export function reviewWorkbook(items:ReviewedChange[]){
  if(!items.length)throw Error('저장할 오류를 선택하세요.')
  const states={잔여:0,신규:0,'수정 전 확인':0,'수정 후 확인':0}
  const reviews:Record<ReviewStatus,number>={미검토:0,'검토 완료':0,보류:0}
  // 사람이 검토를 마쳐도 전후 비교의 오류 상태는 그대로 둔다.
  const rows=items.map(i=>{
    if(i.state==='해결'||typeof i.state!=='string'||!Object.hasOwn(states,i.state)||
        typeof i.review!=='string'||!Object.hasOwn(reviews,i.review))throw Error('검토 상태를 확인하세요.')
    states[i.state]++
    reviews[i.review]++
    return [...changeRow(i),i.review]
  })
  return workbook([{
    title:'선택 요약',widths:[22,15],
    rows:[['구분','오류 건수'],['선택 합계',items.length],...Object.entries(states),...Object.entries(reviews)]
  },{
    title:'선택 오류',widths:[...changeWidths,16],filter:true,
    rows:[[...changeHeaders,'검토 상태'],...rows]
  }])
}

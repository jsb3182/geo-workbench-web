import readXlsxFile from 'read-excel-file/universal-single-thread'
import {checkedBook} from '../table/tableIO'
import {workbook} from '../table/tableReport'
import {groupNumber,near,rowNumber,type SavedGroups} from './savedGroups'

export type GroupIssue={
  kind:string,sheet:'선택 필지'|'그룹 비교'|'선택 기준'
  excelRow?:number,row?:number,group?:number,face?:number
}
export type GroupCheck={count:number,issues:GroupIssue[]}
const positive=(value:unknown):value is number=>typeof value==='number'&&value>0&&Number.isFinite(value)
const equal=(n:unknown,b:number)=>b===0?n===0:positive(n)&&near(n,b)

// 파일명, 속성값, 좌표와 엑셀의 원문은 기록하지 않는다. 긴 행 번호는 숫자 반올림을 피한다.
export const reportRow=(row?:number)=>row&&row>=1e15?String(row):row??''
export function issueWorkbook(issues:GroupIssue[]){
  return workbook([{
    title:'대조 오류',widths:[26,16,14,21,14,14],filter:true,
    rows:[['오류 유형','비교 시트','엑셀 행','원본 행','그룹 번호','지도 이동'],
      ...issues.map(({kind,sheet,excelRow,row,group,face})=>[
        kind,sheet,excelRow??'',reportRow(row),group??'',face===undefined?'불가':'가능'
      ])]
  }])
}

export async function checkGroupBook(saved:SavedGroups,bytes:Uint8Array):Promise<GroupCheck>{
  const sheets=await readXlsxFile(checkedBook(bytes,true),{trim:false})
  function sheet(name:GroupIssue['sheet'],headers:string[]){
    const found=sheets.filter(s=>s.sheet===name)
    const data=found[0]?.data
    if(found.length!==1||!data?.length||headers.some((h,i)=>h!==data[0][i]))
      throw Error('선택 그룹 엑셀의 '+name+' 시트와 열을 확인하세요.')
    return data.slice(1)
  }
  const detail=sheet('선택 필지',['그룹 번호','원본 행','필지 면적(㎡)','교차 면적(㎡)','교차 비율'])
  const summary=sheet('그룹 비교',['그룹 번호','속성값','자료형','고유 필지 수','교차 면적(㎡)'])
  const settings=sheet('선택 기준',['항목','적용값'])
  const issues:GroupIssue[]=[]
  checkDetails(saved,detail,issues)
  const groups=checkSummary(saved,summary,issues)
  checkSettings(saved,groups,settings,issues)
  return {count:issues.length,issues}
}

function checkDetails(saved:SavedGroups,detail:unknown[][],issues:GroupIssue[]){
  // 엑셀 순서나 원본 행 번호로 지도 배열을 직접 조회하지 않는다.
  const faces=new Map(saved.records.map((r,i)=>[r.row,i]))
  const seen=new Set<number>()
  for(const [i,[no,row,source,overlap,ratio]] of detail.entries()){
    const excelRow=i+2
    if(!rowNumber(row)){
      issues.push({sheet:'선택 필지',excelRow,kind:'원본 행 번호 오류'})
      continue
    }
    const face=faces.get(row)
    const item=face===undefined?undefined:saved.records[face]
    const group=item?.no??(groupNumber(no)?no:undefined)
    const issue=(kind:string)=>issues.push({kind,sheet:'선택 필지',excelRow,row,group,face})
    if(seen.has(row))issue('엑셀 중복')
    seen.add(row)
    if(!groupNumber(no))issue('그룹 번호 오류')
    if(!item){issue('공간자료 누락');continue}
    if(groupNumber(no)&&no!==item.no)issue('그룹 다름')
    if(!equal(source,item.source)||!equal(overlap,item.overlap))issue('면적 다름')
    if(!positive(ratio)||ratio>1||!equal(ratio,Math.min(1,item.overlap/item.source)))issue('비율 다름')
  }
  for(const [face,{row,no}] of saved.records.entries())if(!seen.has(row))
    issues.push({kind:'엑셀 누락',sheet:'선택 필지',row,group:no,face})
}

function checkSummary(saved:SavedGroups,summary:unknown[][],issues:GroupIssue[]){
  const numbers=new Set<number>()
  let total=false
  for(const [i,[no,label,kind,count,amount]] of summary.entries()){
    const excelRow=i+2
    const issue=(kind:string,group?:number)=>issues.push({kind,sheet:'그룹 비교',excelRow,group})
    if(no==='선택 합계'){
      if(total)issue('선택 합계 중복')
      total=true
      if(count!==saved.count||!equal(amount,saved.overlap))issue('선택 합계 다름')
      continue
    }
    if(!groupNumber(no)){issue('그룹 번호 오류');continue}
    if(numbers.has(no))issue('그룹 번호 중복',no)
    numbers.add(no)
    const group=saved.groups.find(g=>g.no===no)
    // 엑셀에는 남지만 도형이 없는 0건 그룹은 정상이다.
    if(count!==(group?.count??0)||!equal(amount,group?.overlap??0))issue('그룹 합계 다름',no)
    if(group?.label!==undefined&&(group.label!==label||group.kind!==kind))issue('그룹 값 다름',no)
  }
  if(!total)issues.push({kind:'선택 합계 누락',sheet:'그룹 비교'})
  for(const {no} of saved.groups)if(!numbers.has(no))
    issues.push({kind:'그룹 누락',sheet:'그룹 비교',group:no})
  return numbers.size
}

// 대조 기준명과 오류 유형의 대응을 전후 비교에서도 사용한다.
export const settingFields:Record<string,string>={
  '시작 거리 다름':'시작(m)','끝 거리 다름':'끝(m)','그룹 수 다름':'선택 그룹 수',
  '필지 수 다름':'고유 필지 수','교차 면적 합계 다름':'교차 면적 합계(㎡)'
}

function checkSettings(saved:SavedGroups,groups:number,settings:unknown[][],issues:GroupIssue[]){
  const expected=new Map<string,[number,string]>()
  function add(kind:string,value:number){expected.set(settingFields[kind],[value,kind])}
  add('시작 거리 다름',saved.from)
  add('끝 거리 다름',saved.to)
  add('그룹 수 다름',groups)
  add('필지 수 다름',saved.count)
  add('교차 면적 합계 다름',saved.overlap)
  const keys=new Set<string>()
  for(const [i,[key,actual]] of settings.entries()){
    const issue=(kind:string)=>issues.push({sheet:'선택 기준',kind,excelRow:i+2})
    if(typeof key!=='string'){issue('선택 기준 항목 오류');continue}
    if(keys.has(key))issue('선택 기준 중복')
    keys.add(key)
    const value=expected.get(key)
    if(!value)continue
    const [number,kind]=value
    if(key==='교차 면적 합계(㎡)'?!equal(actual,number):actual!==number)issue(kind)
  }
  for(const key of expected.keys())if(!keys.has(key))
    issues.push({sheet:'선택 기준',kind:'선택 기준 누락 · '+key})
}

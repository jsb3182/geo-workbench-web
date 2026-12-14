import readXlsxFile from 'read-excel-file/universal-single-thread'
import {checkedBook} from './tableIO'
import {workbook} from './tableReport'
import {groupNumber,near,rowNumber,type SavedGroups} from './savedGroups'

export type GroupIssue={
  kind:string,sheet:'선택 필지'|'그룹 비교'|'선택 기준'
  excelRow?:number,row?:number,group?:number,face?:number
}
export type GroupCheck={count:number,issues:GroupIssue[]}
const equal=(n:unknown,b:number)=>typeof n==='number'&&Number.isFinite(n)&&near(n,b)

// 파일명, 속성값, 좌표와 엑셀의 원문은 기록하지 않는다. 긴 행 번호는 숫자 반올림을 피한다.
export function issueWorkbook(issues:GroupIssue[]){
  return workbook([{
    title:'대조 오류',widths:[26,16,14,21,14,14],filter:true,
    rows:[['오류 유형','비교 시트','엑셀 행','원본 행','그룹 번호','지도 이동'],
      ...issues.map(({kind,sheet,excelRow,row,group,face})=>[
        kind,sheet,excelRow??'',row&&row>=1e15?String(row):row??'',group??'',face===undefined?'불가':'가능'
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
  const index=new Map<string,number>()
  for(const [i,[key]] of settings.entries()){
    if(typeof key!=='string'||index.has(key))
      issues.push({sheet:'선택 기준',kind:'선택 기준 오류 또는 중복',excelRow:i+2})
    else index.set(key,i)
  }
  function setting(key:string,value:number,kind:string,approx=false){
    const i=index.get(key)
    if(i===undefined){issues.push({sheet:'선택 기준',kind:'선택 기준 누락 · '+key});return}
    const actual=settings[i][1]
    if(approx?!equal(actual,value):actual!==value)issues.push({sheet:'선택 기준',kind,excelRow:i+2})
  }
  setting('시작(m)',saved.from,'거리 구간 다름')
  setting('끝(m)',saved.to,'거리 구간 다름')
  setting('고유 필지 수',saved.count,'필지 수 다름')
  setting('교차 면적 합계(㎡)',saved.overlap,'교차 면적 합계 다름',true)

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
    if(seen.has(row)){issue('엑셀 중복');continue}
    seen.add(row)
    if(!groupNumber(no))issue('그룹 번호 오류')
    if(!item){issue('공간자료 누락');continue}
    if(groupNumber(no)&&no!==item.no)issue('그룹 다름')
    if(!equal(source,item.source)||!equal(overlap,item.overlap))issue('면적 다름')
    if(!equal(ratio,Math.min(1,item.overlap/item.source)))issue('비율 다름')
  }
  for(const [face,{row,no}] of saved.records.entries())if(!seen.has(row))
    issues.push({kind:'엑셀 누락',sheet:'선택 필지',row,group:no,face})

  const total=summary.at(-1)
  if(total?.[0]!=='선택 합계')issues.push({kind:'선택 합계 누락',sheet:'그룹 비교'})
  else{
    if(total[3]!==saved.count||!equal(total[4],saved.overlap))
      issues.push({kind:'선택 합계 다름',sheet:'그룹 비교',excelRow:summary.length+1})
    summary.pop()
  }
  const numbers=new Set<number>()
  for(const [i,[no,label,kind,count,amount]] of summary.entries()){
    const excelRow=i+2
    if(!groupNumber(no)||numbers.has(no)){
      issues.push({kind:'그룹 번호 오류 또는 중복',sheet:'그룹 비교',excelRow})
      continue
    }
    numbers.add(no)
    const group=saved.groups.find(g=>g.no===no)
    // 엑셀에는 남지만 도형이 없는 0건 그룹은 정상이다.
    if(count!==(group?.count??0)||!equal(amount,group?.overlap??0))
      issues.push({kind:'그룹 합계 다름',sheet:'그룹 비교',excelRow,group:no})
    if(group?.label!==undefined&&(group.label!==label||group.kind!==kind))
      issues.push({kind:'그룹 값 다름',sheet:'그룹 비교',excelRow,group:no})
  }
  setting('선택 그룹 수',numbers.size,'그룹 수 다름')
  for(const {no} of saved.groups)if(!numbers.has(no))
    issues.push({kind:'그룹 누락',sheet:'그룹 비교',group:no})
  return {count:issues.length,issues}
}

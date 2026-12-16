import readXlsxFile from 'read-excel-file/universal-single-thread'
import {checkedBook} from '../table/tableIO'
import {groupNumber,rowNumber} from './savedGroups'
import {historyStates,maxHistoryItems,maxRevisions} from './historySummary'

function invalid():never{
  throw Error('도형 없음 엑셀의 두 시트와 항목을 확인하세요.')
}

function label(value:unknown){
  if(typeof value!=='string'||!value.trim()||value.length>128||/^\s*[=+@-]/.test(value))invalid()
  return value
}

function original(value:unknown){
  if(value==null)return
  // 저장할 때 16자리 이상은 반드시 문자열로 쓰므로 반올림된 엑셀 숫자를 추측하지 않는다.
  if(typeof value==='string'&&/^[1-9]\d{0,15}$/.test(value)&&rowNumber(Number(value)))return Number(value)
  if(!rowNumber(value)||value>=1e15)invalid()
  return value
}

function entry(round:unknown,state:unknown,count:unknown,row:unknown){
  if(!rowNumber(round)||round>maxRevisions||typeof count!=='number'||!Number.isSafeInteger(count)||count<0)invalid()
  const change=historyStates.find(s=>s===state)
  if(!change)invalid()
  return {round,state:change,count,row:original(row)}
}

export async function readHistoryBook(bytes:Uint8Array){
  const sheets=await readXlsxFile(checkedBook(bytes,'history'),{trim:false,parseNumber:value=>{
    if(!/^\d{1,16}(?:\.0+)?$/.test(value))invalid()
    return Number(value)
  }})
  if(sheets.length!==2)invalid()
  function rows(name:string,header:string[]){
    const data=sheets.find(sheet=>sheet.sheet===name)?.data
    if(!data?.length||data.length>maxHistoryItems+1||data[0].length!==header.length||
      header.some((h,i)=>h!==data[0][i]))invalid()
    // 중간에 삭제한 행은 건너뛰되 실제 중복 행과 0건은 대조기에 모두 넘긴다.
    return data.slice(1).filter(row=>row.some(v=>v!=null))
  }
  const summary=rows('도형 없음',['회차','변화','항목','건수','원본 행']).map(
    ([round,state,title,count,row])=>({...entry(round,state,count,row),title:label(title)}))
  const details=rows('오류 상세',['회차','변화','오류 유형','건수','비교 시트','원본 행','그룹 번호','지도 이동']).map(
    ([round,state,kind,count,sheet,row,group,jump])=>{
      if(jump!=='불가'||(group!=null&&!groupNumber(group))||
        (sheet!=='선택 필지'&&sheet!=='그룹 비교'&&sheet!=='선택 기준'))invalid()
      return {...entry(round,state,count,row),sheet,kind:label(kind),group:group??undefined}
    })
  return {summary,details}
}

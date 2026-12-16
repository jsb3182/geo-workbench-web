import {unzipSync,zipSync} from 'fflate'
import {readSheet} from 'read-excel-file/universal-single-thread'
import Papa from 'papaparse'
import {prepareSheet,sizeError} from './tableJoin'

export const fileLimit=20*1024*1024
const tooLarge='파일과 압축 해제 후 용량을 각각 20MB 이내로 줄여 주세요.'
export function checkedBook(bytes:Uint8Array,comparison:boolean|'history'=false){
  if(bytes.length>fileLimit)throw Error(tooLarge)
  // 두 이력 시트는 각각 최대 10만 항목이다. 업로드 상한과 기존 대조·연계 시트의 한도는 유지한다.
  const history=comparison==='history'
  const limit=history?100001:comparison?20001:10001
  const maxSize=history?120*1024*1024:fileLimit
  const rowRef=history?/^[1-9]\d{0,5}$/:/^\d{1,5}$/
  const cellRef=history?/^([A-H])([1-9]\d{0,5})$/:/^([A-Z]{1,3})(\d{1,5})$/
  const worksheet=/^xl\/worksheets\/[^/]+\.xml$/i
  let size=0,entries=0,sheets=0,metadata=0
  const parts=unzipSync(bytes,{filter:item=>{
    size+=item.originalSize
    if(history){
      if(worksheet.test(item.name))sheets++
      else metadata+=item.originalSize
      if(sheets>2||metadata>fileLimit)throw Error('이력 엑셀의 시트와 부가 자료를 확인하세요.')
    }
    if(++entries>512||size>maxSize)throw Error(history?'이력 엑셀의 압축 해제 용량과 파일 수를 확인하세요.':tooLarge)
    if(/vbaProject|externalLinks|embeddings|activeX/i.test(item.name))throw Error('매크로·외부 연결·포함 개체를 제거하고 XLSX로 저장하세요.')
    return /\.(xml|rels)$/i.test(item.name)&&!item.name.includes('..')
  }})
  for(const [name,part] of Object.entries(parts)){
    const sheet=worksheet.test(name)
    if(!sheet&&!history)continue
    const xml=new TextDecoder('utf-8',{fatal:true}).decode(part)
    if(history&&name==='xl/workbook.xml'&&xml.match(/<(?:[\w.-]+:)?sheet\b/g)?.length!==2)
      throw Error('이력 엑셀의 두 시트를 확인하세요.')
    if(history&&(/<!DOCTYPE|macroEnabled|vbaProject|\bTargetMode\s*=\s*["']External["']/i.test(xml)||
      (!sheet&&/<(?:[\w.-]+:)?sheetData\b/.test(xml))))throw Error('이력 엑셀의 형식과 외부 연결을 확인하세요.')
    if(!sheet)continue
    if(comparison&&/<(?:[\w.-]+:)?f\b/i.test(xml))throw Error('수식이 없는 엑셀을 사용하세요.')
    let rows=0,last=0,cols=0
    for(const match of xml.matchAll(/<(?:[\w.-]+:)?(row|c)\b([^>]*)>/g)){
      const ref=/\sr\s*=\s*["']([^"']+)["']/.exec(match[2])?.[1]
      if(history&&!ref)throw Error(sizeError)
      if(match[1]==='row'){
        rows++
        if(ref&&!rowRef.test(ref))throw Error(sizeError)
        last=Math.max(last,Number(ref)||rows)
      }else if(ref){
        const cell=cellRef.exec(ref)
        if(!cell)throw Error(sizeError)
        cols=Math.max(cols,[...cell[1]].reduce((n,c)=>26*n+c.charCodeAt(0)-64,0))
        last=Math.max(last,Number(cell[2]))
      }
      if(history&&(rows>limit||last>limit))throw Error('이력 시트는 최대 10만 행입니다.')
      if(!history&&(rows>limit||last>limit||cols>256||(last-1)*cols>500000))
        throw Error(comparison?'대조할 시트의 행과 열 수를 확인하세요. 최대 2만 행입니다.':sizeError)
    }
  }
  return zipSync(parts,{level:0})
}
export async function readTable(name:string,bytes:Uint8Array){
  if(bytes.length>fileLimit)throw Error(tooLarge)
  if(/\.xlsx$/i.test(name)){
    const data=await readSheet(checkedBook(bytes),{trim:false,parseNumber:(s:string)=>{
      if(Math.abs(Number(s))>=1e15)throw Error('긴 번호는 엑셀에서 텍스트로 저장해야 합니다.')
      return s
    }})
    return prepareSheet(data)
  }
  if(!/\.csv$/i.test(name))throw Error('CSV 또는 XLSX 파일을 선택하세요.')
  let text:string
  try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes)}
  catch{text=new TextDecoder('euc-kr',{fatal:true}).decode(bytes)}
  const parsed=Papa.parse<string[]>(text.replace(/(?:\r\n|\r|\n)$/,''),{delimiter:',',preview:10002})
  if(parsed.errors.length)throw Error('CSV 구분자와 따옴표를 확인하세요.')
  return prepareSheet(parsed.data)
}
export function reportRows(values:Record<string,string|number>[]){
  const keys=['행 번호','처리 상태','검토 사유','연결 방법','조회 값','pnu']
  const headers=[...new Set([...keys,...values.flatMap(v=>Object.keys(v))])]
  return [headers,...values.map(v=>headers.map(k=>Object.hasOwn(v,k)?String(v[k]):''))]
}

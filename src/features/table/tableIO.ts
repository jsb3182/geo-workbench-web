import {unzipSync,zipSync} from 'fflate'
import {readSheet} from 'read-excel-file/universal-single-thread'
import Papa from 'papaparse'
import {prepareSheet,sizeError} from './tableJoin'

export const fileLimit=20*1024*1024
const tooLarge='파일과 압축 해제 후 용량을 각각 20MB 이내로 줄여 주세요.'
export const distanceFileLimit=1024*1024
type BookMode=boolean|'history'|'distance'|'distanceReview'
const distanceError='거리표 엑셀의 두 시트와 셀 범위, 수식 및 외부 연결 여부를 확인하세요.'

// 셀을 배열로 펼치기 전에 희소 시트와 같은 위치에 덮어 쓴 값을 거른다.
function checkDistanceSheet(xml:string,lastColumn:'M'|'O'){
  let row=0,col='',dimension=false
  for(const [,tag,attrs] of xml.matchAll(/<(?:[\w.-]+:)?(dimension|row|c)\b([^<>]*)>/g)){
    const refs=attrs.match(/\s(?:r|ref)\s*=/g)
    if(refs?.length!==1)throw Error(distanceError)
    if(tag==='dimension'){
      const range=/\sref\s*=\s*["']([A-O])([1-9]\d?)(?::([A-O])([1-9]\d?))?["']/.exec(attrs)
      if(dimension||!range||range[1]>lastColumn||Number(range[2])>64||
          range[3]&&(range[3]>lastColumn||range[1]>range[3]||Number(range[2])>Number(range[4])||Number(range[4])>64))throw Error(distanceError)
      dimension=true
      continue
    }
    const ref=/\sr\s*=\s*["']([^"']+)["']/.exec(attrs)?.[1]
    if(!ref)throw Error(distanceError)
    if(tag==='row'){
      if(!/^[1-9]\d?$/.test(ref)||Number(ref)<=row||Number(ref)>64)throw Error(distanceError)
      row=Number(ref)
      col=''
    }else{
      if(!row||ref[0]>lastColumn||!/^[A-O][1-9]\d?$/.test(ref)||Number(ref.slice(1))!==row||ref[0]<=col)throw Error(distanceError)
      col=ref[0]
    }
  }
}

export function checkedBook(bytes:Uint8Array,comparison:BookMode=false){
  if(comparison!=='distance'&&comparison!=='distanceReview')return unpackBook(bytes,comparison)
  if(bytes.length>distanceFileLimit)throw Error('거리표 엑셀을 1MB 이내로 줄여 주세요.')
  // 압축 해제기와 문자 변환기의 내부 예외는 화면에 노출하지 않는다.
  try{return unpackBook(bytes,comparison)}
  catch{throw Error(distanceError)}
}
function unpackBook(bytes:Uint8Array,comparison:BookMode){
  if(bytes.length>fileLimit)throw Error(tooLarge)
  // 두 이력 시트는 각각 최대 10만 항목이다. 업로드 상한과 기존 대조·연계 시트의 한도는 유지한다.
  const history=comparison==='history',distance=comparison==='distance'||comparison==='distanceReview'
  const paired=history||distance
  const names=new Set<string>()
  const limit=history?100001:comparison?20001:10001
  const maxSize=distance?4*distanceFileLimit:history?120*1024*1024:fileLimit
  const rowRef=history?/^[1-9]\d{0,5}$/:/^\d{1,5}$/
  const cellRef=history?/^([A-H])([1-9]\d{0,5})$/:/^([A-Z]{1,3})(\d{1,5})$/
  const worksheet=/^xl\/worksheets\/[^/]+\.xml$/i
  let size=0,entries=0,sheets=0,metadata=0
  const parts=unzipSync(bytes,{filter:item=>{
    size+=item.originalSize
    if(distance){
      const key=item.name.toLowerCase()
      if(names.has(key)||key.includes('..')||/^\/|[\\:\0]|macrosheets|connections\.xml/i.test(key)||
          (!item.compression&&item.size!==item.originalSize))throw Error(distanceError)
      names.add(key)
    }
    if(paired){
      if(worksheet.test(item.name))sheets++
      else metadata+=item.originalSize
      if(sheets>2||metadata>fileLimit)throw Error('이력 엑셀의 시트와 부가 자료를 확인하세요.')
    }
    if(++entries>(distance?64:512)||size>maxSize)throw Error(history?'이력 엑셀의 압축 해제 용량과 파일 수를 확인하세요.':tooLarge)
    if(/vbaProject|externalLinks|embeddings|activeX/i.test(item.name))throw Error('매크로·외부 연결·포함 개체를 제거하고 XLSX로 저장하세요.')
    return /\.(xml|rels)$/i.test(item.name)&&!item.name.includes('..')
  }})
  if(distance&&(sheets!==2||!parts['xl/workbook.xml']||!parts['xl/_rels/workbook.xml.rels']))throw Error(distanceError)
  // 좌표 포함 변화표는 O열, 기존 거리표는 M열까지다. 파일명과 무관하게 시트 이름으로 확인한다.
  const changes=comparison==='distanceReview'&&/<(?:[\w.-]+:)?sheet\b[^<>]*?\sname\s*=\s*["']거리 변화["']/.test(
    new TextDecoder('utf-8',{fatal:true}).decode(parts['xl/workbook.xml']))
  for(const [name,part] of Object.entries(parts)){
    const sheet=worksheet.test(name)
    if(!sheet&&!paired)continue
    const xml=new TextDecoder('utf-8',{fatal:true}).decode(part)
    if(paired&&name==='xl/workbook.xml'&&xml.match(/<(?:[\w.-]+:)?sheet\b/g)?.length!==2)
      throw Error('이력 엑셀의 두 시트를 확인하세요.')
    if(paired&&(/<!DOCTYPE|macroEnabled|vbaProject|\bTargetMode\s*=\s*["']External["']/i.test(xml)||
      (!sheet&&/<(?:[\w.-]+:)?sheetData\b/.test(xml))))throw Error('이력 엑셀의 형식과 외부 연결을 확인하세요.')
    if(distance){
      if(/<(?:[\w.-]+:)?(?:f|formula[12]?|externalReference|oleObject|hyperlink)\b/i.test(xml)||
          /<(?:[\w.-]+:)?definedName\b[^<>]*>[^<]*[=(\[]/i.test(xml)||
          !sheet&&/<(?:[\w.-]+:)?dimension\b/i.test(xml)||
          /\.rels$/i.test(name)&&/\bTargetMode\s*=\s*["'](?!Internal["'])|\bTarget\s*=\s*["'](?!\/?[\w.-]+(?:\/[\w.-]+)*["'])/i.test(xml))
        throw Error(distanceError)
      if(sheet)checkDistanceSheet(xml,changes?'O':'M')
      continue
    }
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

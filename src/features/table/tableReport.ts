import {strToU8,Zip,ZipDeflate,zipSync} from 'fflate'
const encode=(s:string)=>strToU8(s)
// CSV를 스프레드시트에서 열어도 사용자 속성·사유가 수식으로 실행되지 않게 한다.
export function csv(rows:string[][]){
  return encode('\uFEFF'+rows.map(row=>row.map(s=>'"'+(/^[\s\uFEFF]*[=+@-]/.test(s)?"'":'')+s.replaceAll('"','""')+'"').join(',')).join('\r\n'))
}
// 엑셀이 _x0041_ 같은 문자 조합을 유니코드 이스케이프로 바꾸지 않게 한다.
const xml=(s:string)=>s.replace(/_(?=x[0-9a-fA-F]{4}_)/g,'_x005F_').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
function column(n:number):string{
  return (n>=26?column(Math.floor(n/26)-1):'')+String.fromCharCode(65+n%26)
}
export function excel(rows:string[][],title:'검수'|'연계 결과'='연계 결과'){
  return workbook([{title,rows}])
}
export type WorkbookSheet={
  title:'검수'|'연계 결과'|'영향권 필지'|'선별 기준'|'구간별 통계'|'필지별 비교'|'집계 기준'|'속성별 집계'|'선택 필지'|'선택 기준'|'그룹 비교'|'대조 오류'|'전후 요약'|'전후 오류'|'선택 요약'|'선택 오류'|'회차 요약'|'오류 이력'|'선택 회차 요약'|'선택 오류 이력'|'도형 없음'|'오류 상세'|'검수 차이'|'거리 비교'|'거리 변화'|'비교 기준'|'교차 검수 오류'|'검수 요약'
    |'일조 구간'|'강우 경로'|'비교 요약'|'장소별 오류 변화'|'지도 번호 확인'|'변화표 내부 오류'
  rows:(string|number|{percent:number})[][]
  widths?:number[]
  filter?:boolean
}
const ns='http://schemas.openxmlformats.org/'
const main=ns+'spreadsheetml/2006/main'
function sheetStart(widths?:number[]){
  const layout=widths?'<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>'+
    widths.map((width,j)=>`<col min="${j+1}" max="${j+1}" width="${width}" customWidth="1"/>`).join('')+'</cols>':''
  return `<worksheet xmlns="${main}">${layout}<sheetData>`
}
function sheetEnd(rows:number,columns:number){
  const range=columns?`<autoFilter ref="A1:${column(columns-1)}${rows}"/>`:''
  return `</sheetData>${range}</worksheet>`
}
function rowXml(row:WorkbookSheet['rows'][number],i:number,heading:boolean){
  const items=row.map((v,j)=>{
    const ref=column(j)+(i+1)
    if(typeof v!=='string'){
      const pct=typeof v==='object'
      const n=pct?v.percent/100:v
      if(!Number.isFinite(n))throw Error('엑셀에 저장할 숫자를 확인하세요.')
      return `<c r="${ref}" s="${pct?2:0}"><v>${n}</v></c>`
    }
    const style=heading?' s="1"':''
    return `<c r="${ref}"${style} t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`
  })
  return `<row r="${i+1}">${items.join('')}</row>`
}
function worksheet({rows,widths,filter}:WorkbookSheet){
  const cells=rows.map((row,i)=>rowXml(row,i,!!widths&&i===0)).join('')
  return encode(sheetStart(widths)+cells+sheetEnd(rows.length,filter?rows[0].length:0))
}
function styles(){
  return encode(`<styleSheet xmlns="${main}">
    <numFmts count="1"><numFmt numFmtId="164" formatCode="0.00###%"/></numFmts>
    <fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts>
    <fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF16456D"/><bgColor indexed="64"/></patternFill></fill></fills>
    <borders count="1"><border/></borders>
    <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
    <cellXfs count="3">
      <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
      <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
      <xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
    </cellXfs>
    <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
  </styleSheet>`)
}
function workbookParts(sheets:Pick<WorkbookSheet,'title'|'widths'>[]){
  const rel=ns+'officeDocument/2006/relationships'
  const links=(entries:string[][])=>encode('<Relationships xmlns="'+ns+'package/2006/relationships">'+
    entries.map(([type,target],i)=>`<Relationship Id="rId${i+1}" Type="${rel}/${type}" Target="${target}"/>`).join('')+'</Relationships>')
  const names=sheets.map(({title},i)=>`<sheet name="${title}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join('')
  const parts=sheets.map((_,i)=>['worksheet',`worksheets/sheet${i+1}.xml`])
  const files:Record<string,Uint8Array>={}
  if(sheets.some(s=>s.widths)){
    parts.push(['styles','styles.xml'])
    files['xl/styles.xml']=styles()
  }
  const types=[['sheet.main','workbook.xml'],...parts].map(([type,path])=>
    `<Override PartName="/xl/${path}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.${type}+xml"/>`).join('')
  return {...files,
    '[Content_Types].xml':encode('<Types xmlns="'+ns+'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'+types+'</Types>'),
    '_rels/.rels':links([['officeDocument','xl/workbook.xml']]),
    'xl/workbook.xml':encode('<workbook xmlns="'+main+'" xmlns:r="'+rel+'"><sheets>'+names+'</sheets></workbook>'),
    'xl/_rels/workbook.xml.rels':links(parts)
  }
}
export function workbook(sheets:WorkbookSheet[],mtime?:Date){
  const files:Record<string,Uint8Array>={}
  sheets.forEach((s,i)=>files['xl/worksheets/sheet'+(i+1)+'.xml']=worksheet(s))
  return zipSync({...files,...workbookParts(sheets)},mtime?{mtime}:{})
}

// 항목 하나에 차이가 여러 개일 수 있다. 압축 전 시트 전체를 메모리에 쌓지 않는다.
export function differenceSheet(rows:Iterable<(string|number)[]>):Uint8Array{
  const widths=[10,16,16,22,48,21,14,14,14,22]
  const chunks:Uint8Array[]=[]
  let length=0
  const zip=new Zip((error,chunk)=>{
    if(error)throw error
    chunks.push(chunk)
    length+=chunk.length
  })
  const sheet=new ZipDeflate('xl/worksheets/sheet1.xml',{level:1})
  zip.add(sheet)
  let count=0,block=sheetStart(widths)
  for(const row of rows){
    if(count>=1048576)throw Error('엑셀 한 시트에 저장할 수 있는 행 수를 초과했습니다.')
    if(row.length!==widths.length||row.some(v=>typeof v==='string'&&v.length>32767))
      throw Error('검수 차이의 열 수와 셀 길이를 확인하세요.')
    block+=rowXml(row,count,count===0)
    count++
    if(count%1000===0||block.length>=1048576){
      sheet.push(encode(block))
      block=''
    }
  }
  if(count<2)throw Error('저장할 검수 차이가 없습니다.')
  sheet.push(encode(block+sheetEnd(count,widths.length)),true)
  for(const [name,bytes] of Object.entries(workbookParts([{title:'검수 차이',widths}]))){
    const file=new ZipDeflate(name)
    zip.add(file)
    file.push(bytes,true)
  }
  zip.end()
  const out=new Uint8Array(length)
  let offset=0
  for(const chunk of chunks){out.set(chunk,offset);offset+=chunk.length}
  return out
}

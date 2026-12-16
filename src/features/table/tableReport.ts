import {strToU8,zipSync} from 'fflate'
const encode=(s:string)=>strToU8(s)
// CSV를 스프레드시트에서 열어도 사용자 속성·사유가 수식으로 실행되지 않게 한다.
export function csv(rows:string[][]){
  return encode('\uFEFF'+rows.map(row=>row.map(s=>'"'+(/^[\s\uFEFF]*[=+@-]/.test(s)?"'":'')+s.replaceAll('"','""')+'"').join(',')).join('\r\n'))
}
// 엑셀이 _x0041_ 같은 문자 조합을 유니코드 이스케이프로 바꾸지 않게 한다.
const xml=(s:string)=>s.replace(/_(?=x[0-9a-fA-F]{4}_)/g,'_x005F_').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
function column(n:number):string{
  return (n>=26?column(Math.floor(n/26)-1):'')+String.fromCharCode(65+n%26)
}
export function excel(rows:string[][],title:'검수'|'연계 결과'='연계 결과'){
  return workbook([{title,rows}])
}
export type WorkbookSheet={
  title:'검수'|'연계 결과'|'영향권 필지'|'선별 기준'|'구간별 통계'|'필지별 비교'|'집계 기준'|'속성별 집계'|'선택 필지'|'선택 기준'|'그룹 비교'|'대조 오류'|'전후 요약'|'전후 오류'|'선택 요약'|'선택 오류'|'회차 요약'|'오류 이력'|'선택 회차 요약'|'선택 오류 이력'|'도형 없음'|'오류 상세'
  rows:(string|number|{percent:number})[][]
  widths?:number[]
  filter?:boolean
}
function worksheet({rows,widths,filter}:WorkbookSheet,main:string){
  const layout=widths?'<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>'+
    widths.map((width,j)=>`<col min="${j+1}" max="${j+1}" width="${width}" customWidth="1"/>`).join('')+'</cols>':''
  const cells=rows.map((row,i)=>{
    const items=row.map((v,j)=>{
      const ref=column(j)+(i+1)
      if(typeof v!=='string'){
        const pct=typeof v==='object'
        const n=pct?v.percent/100:v
        if(!Number.isFinite(n))throw Error('엑셀에 저장할 숫자를 확인하세요.')
        return `<c r="${ref}" s="${pct?2:0}"><v>${n}</v></c>`
      }
      const style=widths&&i===0?' s="1"':''
      return `<c r="${ref}"${style} t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`
    })
    return `<row r="${i+1}">${items.join('')}</row>`
  }).join('')
  const range=filter?`<autoFilter ref="A1:${column(rows[0].length-1)}${rows.length}"/>`:''
  return encode(`<worksheet xmlns="${main}">${layout}<sheetData>${cells}</sheetData>${range}</worksheet>`)
}
function styles(main:string){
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
export function workbook(sheets:WorkbookSheet[]){
  const ns='http://schemas.openxmlformats.org/'
  const rel=ns+'officeDocument/2006/relationships'
  const main=ns+'spreadsheetml/2006/main'
  const links=(entries:string[][])=>encode('<Relationships xmlns="'+ns+'package/2006/relationships">'+
    entries.map(([type,target],i)=>`<Relationship Id="rId${i+1}" Type="${rel}/${type}" Target="${target}"/>`).join('')+'</Relationships>')
  const names=sheets.map(({title},i)=>`<sheet name="${title}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join('')
  const parts=sheets.map((_,i)=>['worksheet',`worksheets/sheet${i+1}.xml`])
  const files:Record<string,Uint8Array>={}
  sheets.forEach((s,i)=>files['xl/'+parts[i][1]]=worksheet(s,main))
  if(sheets.some(s=>s.widths)){
    parts.push(['styles','styles.xml'])
    files['xl/styles.xml']=styles(main)
  }
  const types=[['sheet.main','workbook.xml'],...parts].map(([type,path])=>
    `<Override PartName="/xl/${path}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.${type}+xml"/>`).join('')
  return zipSync({...files,
    '[Content_Types].xml':encode('<Types xmlns="'+ns+'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'+types+'</Types>'),
    '_rels/.rels':links([['officeDocument','xl/workbook.xml']]),
    'xl/workbook.xml':encode('<workbook xmlns="'+main+'" xmlns:r="'+rel+'"><sheets>'+names+'</sheets></workbook>'),
    'xl/_rels/workbook.xml.rels':links(parts)
  })
}

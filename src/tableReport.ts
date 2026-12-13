import {strToU8,zipSync} from 'fflate'
const encode=(s:string)=>strToU8(s)
// CSV를 스프레드시트에서 열어도 사용자 속성·사유가 수식으로 실행되지 않게 한다.
export function csv(rows:string[][]){
  return encode('\uFEFF'+rows.map(row=>row.map(s=>'"'+(/^[\s\uFEFF]*[=+@-]/.test(s)?"'":'')+s.replaceAll('"','""')+'"').join(',')).join('\r\n'))
}
const xml=(s:string)=>s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
function column(n:number):string{
  return (n>=26?column(Math.floor(n/26)-1):'')+String.fromCharCode(65+n%26)
}
export function excel(rows:string[][],title:'검수'|'연계 결과'='연계 결과'){
  const ns='http://schemas.openxmlformats.org/'
  const rel=ns+'officeDocument/2006/relationships'
  const main=ns+'spreadsheetml/2006/main'
  const links=(type:string,target:string)=>encode('<Relationships xmlns="'+ns+'package/2006/relationships"><Relationship Id="rId1" Type="'+rel+'/'+type+'" Target="'+target+'"/></Relationships>')
  const cells=rows.map((r,i)=>'<row r="'+(i+1)+'">'+r.map((v,j)=>'<c r="'+column(j)+(i+1)+'" t="inlineStr"><is><t xml:space="preserve">'+xml(v)+'</t></is></c>').join('')+'</row>').join('')
  return zipSync({
    '[Content_Types].xml':encode('<Types xmlns="'+ns+'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'),
    '_rels/.rels':links('officeDocument','xl/workbook.xml'),
    'xl/workbook.xml':encode('<workbook xmlns="'+main+'" xmlns:r="'+rel+'"><sheets><sheet name="'+title+'" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels':links('worksheet','worksheets/sheet1.xml'),
    'xl/worksheets/sheet1.xml':encode('<worksheet xmlns="'+main+'"><sheetData>'+cells+'</sheetData></worksheet>')
  })
}

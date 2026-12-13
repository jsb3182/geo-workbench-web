import {strToU8,zipSync} from 'fflate'
import {originalRows,reference} from './snapArchive'
import type {Layer,Format,Surface,SourceRow} from './snap'

const encode=(s:string)=>strToU8(s)
// CSV를 스프레드시트에서 열어도 사용자 속성·사유가 수식으로 실행되지 않게 한다.
function csv(rows:string[][]){
  return encode('\uFEFF'+rows.map(row=>row.map(s=>'"'+(/^[\s\uFEFF]*[=+@-]/.test(s)?"'":'')+s.replaceAll('"','""')+'"').join(',')).join('\r\n'))
}
const xml=(s:string)=>s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
function excel(rows:string[][]){
  const ns='http://schemas.openxmlformats.org/'
  const rel=ns+'officeDocument/2006/relationships'
  const main=ns+'spreadsheetml/2006/main'
  const links=(type:string,target:string)=>encode('<Relationships xmlns="'+ns+'package/2006/relationships"><Relationship Id="rId1" Type="'+rel+'/'+type+'" Target="'+target+'"/></Relationships>')
  const cells=rows.map(r=>'<row>'+r.map(v=>'<c t="inlineStr"><is><t xml:space="preserve">'+xml(v)+'</t></is></c>').join('')+'</row>').join('')
  return zipSync({
    '[Content_Types].xml':encode('<Types xmlns="'+ns+'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'),
    '_rels/.rels':links('officeDocument','xl/workbook.xml'),
    'xl/workbook.xml':encode('<workbook xmlns="'+main+'" xmlns:r="'+rel+'"><sheets><sheet name="검수" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels':links('worksheet','worksheets/sheet1.xml'),
    'xl/worksheets/sheet1.xml':encode('<worksheet xmlns="'+main+'"><sheetData>'+cells+'</sheetData></worksheet>')
  })
}
function dbf(rows:SourceRow[],table:string,fields:string[][]){
  const keys=[...new Set(rows.flatMap(r=>Object.keys(r.values)))]
  const columns=['원본 행',...keys].map((key,i)=>{
    const name='F'+(i+1)
    fields.push([table,name,key])
    const get=(row:SourceRow,j:number)=>{
      if(!i)return row.fid??String(j+1)
      const value=Object.hasOwn(row.values,key)?row.values[key]:null
      if(value instanceof Uint8Array)throw Error('바이너리 속성은 GeoPackage로 저장하세요.')
      return value==null?'':typeof value==='object'?JSON.stringify(value):String(value)
    }
    const width=rows.reduce((w,row,k)=>Math.max(w,encode(get(row,k)).length),1)
    if(width>254)throw Error('SHP 필드의 254바이트를 초과합니다. GeoPackage로 저장하세요.')
    return {name,width,get}
  })
  const length=columns.reduce((sum,c)=>sum+c.width,1),offset=33+32*columns.length
  if(length>4000||columns.length>255||length*rows.length>40000000)throw Error('DBF 저장 한도를 초과합니다. GeoPackage로 저장하세요.')
  const b=new Uint8Array(offset+rows.length*length+1),dv=new DataView(b.buffer),now=new Date()
  b.set([3,now.getFullYear()-1900,now.getMonth()+1,now.getDate()])
  dv.setUint32(4,rows.length,true);dv.setUint16(8,offset,true);dv.setUint16(10,length,true)
  columns.forEach(({name,width},i)=>{
    const start=32+i*32
    b.set(encode(name),start);b[start+11]=67;b[start+16]=width
  })
  b[offset-1]=13;b.fill(32,offset);b[b.length-1]=26
  rows.forEach((row,i)=>{
    let j=offset+i*length+1
    for(const c of columns){b.set(encode(c.get(row,i)),j);j+=c.width}
  })
  return b
}
function rings(g:Surface){
  const parts=g.type==='Polygon'?[g.coordinates]:g.coordinates
  return parts.flatMap(poly=>poly.map((r,i)=>{
    let area=0
    for(let k=1;k<r.length;k++)area+=(r[k-1][0]-r[0][0])*(r[k][1]-r[0][1])-(r[k][0]-r[0][0])*(r[k-1][1]-r[0][1])
    return (area>0)===(i===0)?[...r].reverse():r
  }))
}
function shapeFiles(l:Layer,rows:SourceRow[]){
  const shapes=rows.map(row=>row.face===undefined?null:rings(l.faces[row.face]))
  const sizes=shapes.map(parts=>parts?44+parts.reduce((n,r)=>n+4+16*r.length,0):4)
  const shp=new Uint8Array(100+sizes.reduce((n,v)=>n+8+v,0)),shx=new Uint8Array(100+8*rows.length)
  const dv=new DataView(shp.buffer),ix=new DataView(shx.buffer)
  const total=[Infinity,Infinity,-Infinity,-Infinity]
  let start=100
  shapes.forEach((parts,i)=>{
    ix.setInt32(100+i*8,start/2);ix.setInt32(104+i*8,sizes[i]/2)
    dv.setInt32(start,i+1);dv.setInt32(start+4,sizes[i]/2)
    const p=start+8
    start=p+sizes[i]
    if(!parts)return
    dv.setInt32(p,5,true);dv.setInt32(p+36,parts.length,true)
    const bounds=[Infinity,Infinity,-Infinity,-Infinity]
    let n=0,pos=p+44+4*parts.length
    parts.forEach((r,j)=>{
      dv.setInt32(p+44+4*j,n,true)
      for(const [x,y] of r){
        dv.setFloat64(pos,x,true);dv.setFloat64(pos+8,y,true);pos+=16;n++
        for(const b of [bounds,total]){
          b[0]=Math.min(b[0],x);b[1]=Math.min(b[1],y);b[2]=Math.max(b[2],x);b[3]=Math.max(b[3],y)
        }
      }
    })
    dv.setInt32(p+40,n,true)
    bounds.forEach((v,k)=>dv.setFloat64(p+4+8*k,v,true))
  })
  for(const h of [dv,ix]){
    h.setInt32(0,9994);h.setInt32(24,h.byteLength/2)
    h.setInt32(28,1000,true);h.setInt32(32,5,true)
    total.forEach((v,k)=>h.setFloat64(36+8*k,v,true))
  }
  return {shp,shx}
}
export function exportFile(format:Exclude<Format,'gpkg'>,layers:Layer[],log:string[][]){
  if(format==='csv')return csv(log)
  if(format==='xlsx')return excel(log)
  const files:Record<string,Uint8Array>={}
  const fields=[['파일','DBF 필드','원본 이름']]
  layers.forEach((l,i)=>{
    const table='layer_'+(i+1),rows=originalRows(l)
    const {shp,shx}=shapeFiles(l,rows)
    fields.push([table,'',l.name])
    files[table+'.shp']=shp
    files[table+'.shx']=shx
    files[table+'.dbf']=dbf(rows,table,fields)
    files[table+'.prj']=encode(reference(l,i).definition)
    files[table+'.cpg']=encode('UTF-8')
  })
  files['fields.csv']=csv(fields)
  return zipSync(files,{level:4})
}

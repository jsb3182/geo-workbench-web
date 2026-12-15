import type {Feature} from 'geojson'

export type Row={line:number,cells:string[],values:Record<string,string>}
export type SheetData={fields:string[],rows:Row[]}
export type Result={row:Row,query:string,status:'성공'|'실패'|'미일치'|'중복',reason:string,feature?:Feature,method?:string}
export const sizeError='표는 1만 행, 256열, 50만 셀 이하로 나눠 주세요.'
export const pnuPattern=/^\d{10}[12]\d{8}$/
export function prepareSheet(matrix:unknown[][]):SheetData{
  const [header,...body]=matrix
  if(!header?.length||!body.length)throw Error('첫 행에 열 이름, 두 번째 행부터 자료를 넣으세요.')
  if(header.length>256||body.length>10000||body.length*header.length>500000)throw Error(sizeError)
  const fields=header.map(v=>String(v??'').trim())
  if(fields.some(f=>!f||f.length>160)||new Set(fields).size!==fields.length)throw Error('첫 행에 160자 이내의 빈칸이나 중복이 없는 열 이름을 넣으세요.')
  let chars=0
  const rows=body.map((values,i)=>{
    if(values.length>fields.length)throw Error((i+2)+'행이 첫 행의 열 수를 초과했습니다.')
    const cells=fields.map((_,j)=>{
      const value=values[j]
      if(typeof value==='number'&&Number.isInteger(value)&&!Number.isSafeInteger(value))throw Error((i+2)+'행의 긴 번호는 원본에서 텍스트로 저장하세요.')
      const text=value instanceof Date?value.toISOString():String(value??'')
      chars+=text.length
      if(chars>20*1024*1024)throw Error('셀 문자열 합계가 너무 큽니다. 파일을 나눠 주세요.')
      if(text.length>32767)throw Error((i+2)+'행에 32,767자를 초과하는 셀이 있습니다.')
      return text
    })
    return {line:i+2,cells,values:Object.fromEntries(fields.map((k,i)=>[k,cells[i]]))}
  })
  return {fields,rows}
}
export function guessColumn(fields:string[]){
  const names=fields.map(s=>s.replace(/[\s_]/g,'').toLowerCase())
  for(const field of ['pnu','필지고유번호','도로명주소','지번주소','주소','지번','소재지','address']){
    const i=names.indexOf(field)
    if(i>=0)return fields[i]
  }
  return fields.find(k=>/지번|주소|소재지|address/i.test(k))||fields[0]||''
}
export function normalize(text:string){
  return text.normalize('NFKC').replace(/[‐‑–—−]/g,'-').trim().replace(/\s+/g,' ')
    .replace(/ *- */g,'-').replace(/(\d) *번지$/,'$1').replace(/(^| )산 +(?=\d)/g,'$1산').toLowerCase()
}
export function lotId(input:string,district:string){
  if(!/^\d{10}$/.test(district))return ''
  const m=/^(산)?(\d{1,4})(?:-(\d{1,4}))?$/.exec(normalize(input))
  if(!m||!Number(m[2]))return ''
  return district+(m[1]?'2':'1')+m[2].padStart(4,'0')+(m[3]||'0').padStart(4,'0')
}
function idOf(f:Feature){
  const v=f.properties?.pnu??f.properties?.PNU
  return typeof v==='string'&&pnuPattern.test(v)?v:''
}
export function indexParcels(features:Feature[],key:string){
  const byId=new Map<string,Feature[]>(),byText=new Map<string,Feature[]>()
  function add(index:Map<string,Feature[]>,value:string,feature:Feature){
    if(!value||value.length>300)return
    if(!index.has(value))index.set(value,[])
    index.get(value)!.push(feature)
  }
  for(const f of features){
    if(!['Polygon','MultiPolygon'].includes(f.geometry?.type))continue
    const value=f.properties&&Object.hasOwn(f.properties,key)?f.properties[key]:null
    const text=typeof value==='string'||typeof value==='number'?normalize(String(value)):''
    add(byId,idOf(f)||(pnuPattern.test(text)?text:''),f)
    add(byText,text,f)
  }
  return {byId,byText}
}
export function joinRow(row:Row,query:string,index:ReturnType<typeof indexParcels>,district=''):Result{
  const q=normalize(query)
  const fail=(reason:string):Result=>({row,query,status:'실패',reason})
  if(!q||q.length>300)return fail('연결할 값을 1~300자로 입력하세요.')
  if(/^\d{15,}$/.test(q)&&!pnuPattern.test(q)||/^\d+(?:\.\d+)?e[+-]?\d+$/.test(q))return fail('PNU는 19자리 텍스트로 입력하세요.')
  const id=pnuPattern.test(q)?q:lotId(q,district)
  const hits=id&&index.byId.size?index.byId.get(id):index.byText.get(q)
  if(!hits?.length)return {row,query,status:'미일치',reason:'선택한 레이어에 같은 값이 없습니다.'}
  if(hits.length>1)return {row,query,status:'중복',reason:'후보 필지 '+hits.length+'개 · 고유한 열로 다시 연결하세요.'}
  return {row,query,status:'성공',reason:'',feature:hits[0],method:id?'PNU':'속성 일치'}
}

// 여러 후보의 중복은 도형을 배정하지 않는다. 반복 입력은 행을 보존하고 최초 행과 연결한다.
export function review(rows:Result[]):Result[]{
  const first=new Map<string|Feature,number>()
  return rows.map(r=>{
    if(!r.feature)return r
    const key=idOf(r.feature)||(r.feature.geometry.type==='Point'?normalize(r.query):r.feature)
    const line=first.get(key)
    if(line!==undefined)return {...r,status:'중복',reason:line+'행과 같은 대상'}
    first.set(key,r.row.line)
    return {...r,status:'성공',reason:''}
  })
}
export function properties(r:Result){
  const generated:Record<string,string|number>={'행 번호':r.row.line,'처리 상태':r.status,'검토 사유':r.reason,'연결 방법':r.method||'','조회 값':r.query,pnu:r.feature?idOf(r.feature):''}
  if(r.feature?.geometry.type==='Point'){
    const p=r.feature.properties||{}
    for(const k of ['address','lon','lat','x','y','source'])generated[k]=p[k]??''
  }
  const output={...r.row.values,...generated}
  for(const k of Object.keys(generated))if(Object.hasOwn(r.row.values,k)){
    let name=k+'_원본'
    for(let i=2;Object.hasOwn(output,name);i++)name=k+'_원본_'+i
    output[name]=r.row.values[k]
  }
  return output
}

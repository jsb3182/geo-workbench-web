import Papa from 'papaparse'
import {unzipSync} from 'fflate'
import {Network} from './routing'

const mb=1024*1024
function decode(bytes:Uint8Array){
  try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes)}
  catch{return new TextDecoder('euc-kr',{fatal:true}).decode(bytes)}
}

function emme(input:string){
  const graph=new Network('KTDB 형식 · EMME')
  let section=''
  for(const raw of input.split(/\r?\n/)){
    const line=raw.trim()
    if(!line||/^c(?:\s|$)/i.test(line))continue
    if(/^t\s/i.test(line)){
      section=line.toLowerCase().split(/\s+/)[1]
      continue
    }
    if(section!=='nodes'&&section!=='links')continue
    if(!/^a\*?\s*\d/i.test(line))throw Error('추가 레코드만 있는 완전한 EMME 도로망이 필요합니다.')
    const fields=line.replace(/^a\*?\s*/i,'').split(/\s+/)
    if(section==='nodes')graph.addNode(fields[0],fields.slice(6).join(' '))
    else graph.addLink(fields[0],fields[1],fields[2],'',true,fields[3],fields[4])
  }
  graph.info()
  return graph
}

type Get=(key:string)=>string
type Table={columns:string[],each:(consume:(get:Get)=>void)=>void}
function csv(bytes:Uint8Array):Table{
  const parsed=Papa.parse<string[]>(decode(bytes),{skipEmptyLines:'greedy',delimiter:','})
  const columns=parsed.data.shift()?.map(s=>s.trim().toUpperCase())||[]
  if(parsed.errors.length||!columns.length||new Set(columns).size!==columns.length)
    throw Error('CSV 헤더와 따옴표를 확인하세요.')
  return {columns,each(consume){
    for(const row of parsed.data){
      if(row.length!==columns.length)throw Error('CSV 열 수가 일치하지 않습니다.')
      consume(key=>row[columns.indexOf(key)]?.trim()||'')
    }
  }}
}

// SHP의 좌표는 읽지 않고 DBF에서 노드 ID, 이름과 방향별 거리만 순차적으로 꺼낸다.
function dbf(bytes:Uint8Array):Table{
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  const count=view.getUint32(4,true),start=view.getUint16(8,true),width=view.getUint16(10,true)
  if(!width||start<65||start+width*count>bytes.length||count>2000000)throw Error('DBF 헤더와 파일 크기를 확인하세요.')
  const fields=new Map<string,[number,number]>()
  let offset=1
  for(let i=32;i+32<=start && bytes[i]!==13;i+=32){
    const key=decode(bytes.subarray(i,i+11)).split('\0')[0].trim().toUpperCase()
    const size=bytes[i+16]
    if(!size||fields.has(key))throw Error('잘못된 DBF 열입니다.')
    fields.set(key,[offset,offset+size])
    offset+=size
  }
  if(offset!==width)throw Error('DBF 레코드 길이가 올바르지 않습니다.')
  const utf=new TextDecoder('utf-8',{fatal:true}),kr=new TextDecoder('euc-kr')
  return {columns:[...fields.keys()],each(consume){
    for(let p=start;p<start+count*width;p+=width){
      if(bytes[p]===42)continue
      consume(key=>{
        const field=fields.get(key)
        if(!field)return ''
        const data=bytes.subarray(p+field[0],p+field[1])
        let text
        try{text=utf.decode(data)}catch{text=kr.decode(data)}
        return text.replace(/\0/g,'').trim()
      })
    }
  }}
}

function tables([first,second]:Table[]){
  const [nodes,links]=first.columns.includes('LENGTH')?[second,first]:[first,second]
  const has=(table:Table,...keys:string[])=>keys.every(key=>table.columns.includes(key))
  const ktdb=has(links,'I','J','LENGTH')
  const nodeKey=['NODE_ID','NODE','I'].find(key=>has(nodes,key))
  if(!nodeKey||(!ktdb&&!has(links,'F_NODE','T_NODE','LENGTH'))||has(links,'I','F_NODE'))
    throw Error('노드 및 링크 열을 확인하세요. KTDB는 I, J, Length(km), 표준노드링크는 F_NODE, T_NODE, LENGTH(m)를 사용합니다.')
  const graph=new Network(ktdb?'KTDB 형식 · km':'표준노드링크 형식 · m')
  nodes.each(get=>graph.addNode(get(nodeKey),get('NODE_NAME')||get('LABEL')||get('NAME')))
  links.each(get=>{
    if(get('UPDATE_CODE')&&!/^a$/i.test(get('UPDATE_CODE')))throw Error('변경분이 아닌 전체 도로망을 선택하세요.')
    graph.addLink(get(ktdb?'I':'F_NODE'),get(ktdb?'J':'T_NODE'),get('LENGTH'),get('LINK_ID'),ktdb,get('MODES'),get('TYPE'))
  })
  graph.info()
  return graph
}

export async function readRoadFiles(files:File[]){
  if(files.length===1 && /\.zip$/i.test(files[0].name)){
    if(files[0].size>320*mb)throw Error('ZIP은 320 MB까지 열 수 있습니다.')
    let size=0,count=0
    const entries=unzipSync(new Uint8Array(await files[0].arrayBuffer()),{filter(entry){
      if(!/(?:^|\/)(?:MOCT_)?(?:NODE|LINK)\.dbf$/i.test(entry.name))return false
      size+=entry.originalSize
      if(size>600*mb||++count>2)throw Error('DBF 한 쌍만 담긴 600 MB 이하 자료가 필요합니다.')
      return true
    }})
    if(Object.keys(entries).length!==2)throw Error('ZIP에서 MOCT_NODE.dbf와 MOCT_LINK.dbf를 찾을 수 없습니다.')
    return tables(Object.values(entries).map(dbf))
  }
  if(files.length===1&&/\.(211|in|txt)$/i.test(files[0].name)){
    if(files[0].size>96*mb)throw Error('EMME는 96 MB까지 열 수 있습니다.')
    return emme(decode(new Uint8Array(await files[0].arrayBuffer())))
  }
  if(files.length!==2||!files.every(f=>/\.(dbf|csv)$/i.test(f.name)))
    throw Error('CSV 또는 DBF 두 개를 함께 선택하거나 EMME 또는 ZIP 한 개를 선택하세요.')
  if(files.some(f=>f.size>(/\.csv$/i.test(f.name)?48:400)*mb))throw Error('파일당 CSV 48 MB, DBF 400 MB를 넘을 수 없습니다.')
  return tables(await Promise.all(files.map(async f=>
    (/\.csv$/i.test(f.name)?csv:dbf)(new Uint8Array(await f.arrayBuffer())))))
}

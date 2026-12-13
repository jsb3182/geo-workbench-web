import type {Attributes} from './snap'

// SHP에 빈 도형이 있어도 DBF 행 번호는 건너뛰지 않는다.
export function attributes(bytes:Uint8Array|undefined,cpg:string,count:number){
  if(!bytes)return {rows:[],warning:'DBF가 없어 원본 속성을 복원할 수 없습니다.'}
  try{
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
    const offset=view.getUint16(8,true),width=view.getUint16(10,true)
    if(view.getUint32(4,true)!==count||offset<33||offset+count*width>bytes.length||!width)throw Error()
    const code=cpg.trim().replace(/^ANSI\s*/i,'')
    const decoder=new TextDecoder(!code||/^(949|cp949|euc-kr)$/i.test(code)?'euc-kr':code==='65001'?'utf-8':/^125\d$/.test(code)?'windows-'+code:code,{fatal:true})
    const fields:{key:string,type:string,size:number}[]=[]
    let length=1
    for(let i=32;i<offset&&bytes[i]!==13;i+=32){
      const key=decoder.decode(bytes.subarray(i,i+11)).split('\0')[0].trim()
      const type=String.fromCharCode(bytes[i+11]),size=bytes[i+16]
      if(!key||!size||!['C','N','F','D','L'].includes(type)||fields.some(f=>f.key===key))throw Error()
      fields.push({key,type,size})
      length+=size
    }
    if(length!==width||fields.length>256||count*fields.length>1000000)throw Error()
    const rows:Attributes[]=[]
    for(let i=0;i<count;i++){
      let j=offset+i*width
      if(bytes[j++]!==32)throw Error()
      const row:Attributes=Object.create(null)
      for(const {key,size,type} of fields){
        const value=decoder.decode(bytes.subarray(j,j+size)).trimEnd()
        j+=size
        const n=Number(value)
        row[key]=!value?null:['N','F'].includes(type)&&Number.isFinite(n)&&Math.abs(n)<=Number.MAX_SAFE_INTEGER?n:
          type==='L'&&/^[YNTF]$/i.test(value)?/^[YT]$/i.test(value):value
      }
      rows.push(row)
    }
    return {rows,warning:cpg?'':'CPG가 없어 DBF를 한국어 CP949로 읽었습니다.'}
  }catch{return {rows:[],warning:'DBF의 인코딩·필드 또는 행 수를 확인하세요. 속성은 저장되지 않습니다.'}}
}

import type {Layer} from './snap'

// SHP 파서와 지문 생성기가 같은 부속 파일을 두 번 읽지 않도록 한 번만 연다.
export function sourcePart(file:File){
  const kind=/\.shp\.xml$/i.test(file.name)?'shp.xml':file.name.split('.').pop()!.toLowerCase()
  let bytes:Uint8Array<ArrayBuffer>|undefined
  return {kind,read:async()=>bytes??=new Uint8Array(await file.arrayBuffer())}
}

export async function identifyLayers(layers:Layer[],bytes:Uint8Array<ArrayBuffer>,parts:ReturnType<typeof sourcePart>[]=[]){
  try{
    const subtle=globalThis.crypto?.subtle
    if(!subtle)return
    async function hash(data:Uint8Array<ArrayBuffer>){
      const raw=await subtle.digest('SHA-256',data)
      return Array.from(new Uint8Array(raw),n=>n.toString(16).padStart(2,'0')).join('')
    }
    const encode=(value:unknown)=>new TextEncoder().encode(JSON.stringify(value))
    let id=await hash(bytes)
    if(parts.length){
      const manifest=[['shp',id]]
      for(const part of [...parts].sort((a,b)=>a.kind<b.kind?-1:a.kind>b.kind?1:0))
        manifest.push([part.kind,await hash(await part.read())])
      id=await hash(encode(manifest))
    }
    // 같은 파일에서 읽은 면 레이어의 순번만 사용한다. 화면 순서나 다른 파일 수와 독립적이다.
    const ids=layers.length===1?[id]:await Promise.all(layers.map((_,i)=>hash(encode([id,i]))))
    layers.forEach((layer,i)=>{layer.projectId=ids[i]})
  }catch{
    // 지문을 구할 수 없으면 일반 검수는 유지하고 이 파일의 프로젝트 연결만 생략한다.
  }
}

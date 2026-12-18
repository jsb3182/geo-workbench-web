// 지정한 Unsloth GGUF 원본의 각 구간별 SHA-256. 모델 원본 정보는 public/licenses/chat-model.txt에 둔다.
export const modelSize=396705472
const chunkSize=20*1024*1024
export const modelParts=[
  '143ceeaf9bf8bec394f48d96ff2125e387db8980afce59325e839d388ea0d986',
  '2575660329c897d42de0f239c918932a7965d5ff0aa0214d0240ef38df047709',
  'd1a83b268775696083b4a12f0933e1d7007af5f3fd43418623b058b65a267fc7',
  '8a9c13892cf0ef663ba0fb77eaff4b2716dedd705e1557042e89e1766110f4c4',
  '637ada363df08f1b019dd4c5a935de36d8f626b08086ea30e6a77e638a762c32',
  'cda2683bef01ef38825b9e3522d52daf13c809dec3b47310dca5c42802f23158',
  'a9d9ccc3edd0b8c18f02d3f7e09011fa9d4116c19481f706ab97b3aabdad6727',
  'c796b827675d09f088a97c3bc11e99d220c1f5c8af4d6385f96d68083beb5d3e',
  '47b60b44c4dbaed364eec145efd10311a57fac9828e6668b47a9ca1dc35091de',
  '96bb0132f6e1742bf3bf7048cdc51ed683240c0e67397b6343386c0dee8ad076',
  '86fa0b51ee027fae2fb16dbcd18ed02a4516fa290941ee5fc6a2af51dd942df7',
  '86b5552a2056b00d66a59fd3aabfc9c245db43b86495a8135327a787a6919a40',
  'd4da9a60eae6ef37d0d7f032987d90560ec78c068a806653a265f124b8449533',
  '2aa5b3d7a0375570bb587016c960389e1f8a36f3f7f69a07162c82373ceffb90',
  '997ee373a088d3f12093699d560b1bba5b5e8f4f3a59bb6c2ae95f7538a66762',
  '6b94929721745cf46281a2668bc8f870ff25db0474c0bb9aebb0087ba08674c6',
  'f68f27646830ede8b5d891f9c7c498cf195ccd77fc00db7dad8644664898fa01',
  'ea31fb60ae911d4f5defab164133d7db326d97f3595a63d02ee2872ff322680d',
  '5e8accf197b61af34d829d495a4ae15a35d9eaaa0ad184de31edac12d814bdaf'
].map((sha,i)=>({
  path:'./chat-model/qwen3-ac2d9771/part-'+String(i).padStart(2,'0')+'.bin',
  length:Math.min(chunkSize,modelSize-i*chunkSize),
  sha
}))

// 길이 헤더가 누락되거나 부정확해도 조각 한 개의 예상 크기까지만 버퍼에 쓴다.
export async function readPart(response:Response,length:number,sha:string,signal:AbortSignal,report:(bytes:number)=>void){
  const declared=response.headers.get('content-length')
  const reader=response.body?.getReader()
  if(!reader)throw Error('모델 파일 응답을 확인하세요.')
  const stop=()=>{void reader.cancel().catch(()=>{})}
  signal.addEventListener('abort',stop,{once:true})
  try{
    signal.throwIfAborted()
    if(response.status!==200||response.redirected||
       (declared!==null&&!response.headers.has('content-encoding')&&declared!==String(length)))
      throw Error('모델 파일 응답 크기를 확인하세요.')
    const data=new Uint8Array(length)
    let done=0
    for(;;){
      const chunk=await reader.read()
      signal.throwIfAborted()
      if(chunk.done)break
      if(done+chunk.value.byteLength>length)throw Error('모델 파일의 크기가 허용 범위를 넘었습니다.')
      data.set(chunk.value,done)
      done+=chunk.value.byteLength
      report(done)
    }
    if(done!==length)throw Error('모델 파일을 끝까지 받지 못했습니다.')
    const hash=await crypto.subtle.digest('SHA-256',data)
    signal.throwIfAborted()
    const actual=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')
    if(actual!==sha)throw Error('모델 파일의 무결성을 확인할 수 없습니다.')
    return new Blob([data])
  }catch(error){
    stop()
    signal.throwIfAborted()
    throw error
  }finally{
    signal.removeEventListener('abort',stop)
    reader.releaseLock()
  }
}

export async function downloadModel(progress:(done:number,total:number)=>void,signal:AbortSignal){
  const blobs:Blob[]=[]
  let verified=0
  signal.throwIfAborted()
  progress(0,modelSize)
  for(const part of modelParts){
    signal.throwIfAborted()
    const response=await fetch(new URL(part.path,document.baseURI),{
      signal,mode:'same-origin',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'
    })
    blobs.push(await readPart(response,part.length,part.sha,signal,n=>progress(verified+n,modelSize)))
    verified+=part.length
  }
  signal.throwIfAborted()
  return new Blob(blobs)
}

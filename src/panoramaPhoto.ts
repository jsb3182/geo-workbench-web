const invalid=()=>new Error('정상적인 JPEG 또는 PNG 거리 사진 한 장을 선택하세요.')
const limit=20*1024*1024
type Bytes=Uint8Array<ArrayBuffer>

function checkSize(width:number,height:number){
  if(!width||width!==height*2||width>8192)
    throw Error('가로와 세로가 2:1인 8192×4096 이하의 360도 사진을 선택하세요.')
}

// 압축된 텍스트, 프로필, 위치 등 부가 정보는 브라우저 디코더에 넘기지 않는다.
function png(data:Bytes){
  const view=new DataView(data.buffer)
  if(data.length<33||view.getUint32(0)!==0x89504e47||view.getUint32(4)!==0x0d0a1a0a||
    view.getUint32(8)!==13||view.getUint32(12)!==0x49484452)throw invalid()
  const width=view.getUint32(16),height=view.getUint32(20)
  checkSize(width,height)
  const parts=[data.subarray(0,33)]
  let offset=33,pixels=false,count=0
  while(offset+12<=data.length){
    const end=offset+12+view.getUint32(offset)
    if(end>data.length||++count>8192)throw invalid()
    const type=String.fromCharCode(...data.subarray(offset+4,offset+8))
    if(type==='IHDR'||type==='acTL'||type==='fcTL'||type==='fdAT')throw invalid()
    if(type==='IDAT')pixels=true
    if(['PLTE','tRNS','IDAT','IEND'].includes(type))parts.push(data.subarray(offset,end))
    if(type==='IEND'){
      if(!pixels||end!==data.length||end!==offset+12)throw invalid()
      return {width,height,image:new Blob(parts,{type:'image/png'})}
    }
    offset=end
  }
  throw invalid()
}

// JPEG는 점진적으로 저장한 사진의 여러 스캔은 허용하되 크기를 지정하는 프레임은 하나만 허용한다.
function jpeg(data:Bytes){
  if(data[0]!==255||data[1]!==216)throw invalid()
  const view=new DataView(data.buffer),parts:Bytes[]=[]
  let width=0,height=0,offset=2,start=0,count=0,scan=false
  while(offset<data.length){
    const at=scan?data.indexOf(255,offset):offset
    if(at<0||data[at]!==255)throw invalid()
    offset=at+1
    while(data[offset]===255)offset++
    const marker=data[offset++]
    if(scan&&(marker===0||(marker>=0xd0&&marker<=0xd7)))continue
    if(marker===0xd9){
      if(!scan||offset!==data.length)throw invalid()
      parts.push(data.subarray(start))
      return {width,height,image:new Blob(parts,{type:'image/jpeg'})}
    }
    if(offset+2>data.length||++count>4096)throw invalid()
    const length=view.getUint16(offset),end=offset+length
    if(length<2||end>data.length)throw invalid()
    if(marker===0xc0||marker===0xc1||marker===0xc2){
      if(width||length<11)throw invalid()
      width=view.getUint16(offset+5);height=view.getUint16(offset+3)
      checkSize(width,height)
    }else if(marker===0xda){
      if(!width||length<8)throw invalid()
      scan=true
    }else if((marker>=0xe0&&marker<=0xef)||marker===0xfe){
      parts.push(data.subarray(start,at))
      start=end
    }else if(![0xc4,0xdb,0xdd].includes(marker))throw invalid()
    offset=end
  }
  throw invalid()
}

export async function inspectPanorama(file:File){
  if(file.size>limit)throw Error('20MB 이내의 거리 사진을 선택하세요.')
  const type=/\.png$/i.test(file.name)?'image/png':/\.jpe?g$/i.test(file.name)?'image/jpeg':''
  if(!type||(file.type&&file.type!==type))throw invalid()
  const bytes=new Uint8Array(await file.arrayBuffer())
  return type==='image/png'?png(bytes):jpeg(bytes)
}

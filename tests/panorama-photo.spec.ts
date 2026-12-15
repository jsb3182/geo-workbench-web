import {expect,test} from '@playwright/test'
import {inspectPanorama} from '../src/features/street/panoramaPhoto'

const photo=(data:Uint8Array,type='image/jpeg')=>new File([data],type==='image/png'?'사진.png':'사진.jpg',{type})
const word=(n:number)=>[n>>>8,n&255]
function jpeg(w:number,h:number){
  return Uint8Array.from([255,216,255,192,0,11,8,...word(h),...word(w),1,1,17,0,255,218,0,8,1,1,0,0,63,0,1,255,217])
}

test('실제 JPEG·PNG 파일은 원본 크기가 유지되고 부가 정보 없이 다시 디코딩된다',async({page})=>{
  for(const type of ['image/jpeg','image/png']){
    const url=await page.evaluate(type=>{
      const canvas=document.createElement('canvas')
      canvas.width=128;canvas.height=64
      canvas.getContext('2d')!.fillRect(0,0,128,64)
      return canvas.toDataURL(type)
    },type)
    const bytes=Buffer.from(url.split(',')[1],'base64')
    const marker=Buffer.from('Exif\0\0private-test')
    const part=type==='image/png'?Buffer.concat([Buffer.from([0,0,0,marker.length]),Buffer.from('eXIf'),marker,Buffer.alloc(4)]):
      Buffer.concat([Buffer.from([255,225,0,marker.length+2]),marker])
    const at=type==='image/png'?33:2
    const data=Buffer.concat([bytes.subarray(0,at),part,bytes.subarray(at)])
    const {image,width,height}=await inspectPanorama(photo(data,type))
    expect([width,height,image.type]).toEqual([128,64,type])
    const sanitized=Buffer.from(await image.arrayBuffer())
    expect(sanitized.includes(marker)).toBe(false)
    const decoded=await page.evaluate(async({base64,type})=>{
      const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0))
      const bitmap=await createImageBitmap(new Blob([bytes],{type}),{imageOrientation:'flipY'})
      const dims=[bitmap.width,bitmap.height]
      bitmap.close()
      return dims
    },{base64:sanitized.toString('base64'),type})
    expect(decoded).toEqual([128,64])
  }
})

test('사진을 해제하기 전에 용량·2대1 비율·8192픽셀 경계를 검사한다',async()=>{
  expect((await inspectPanorama(photo(jpeg(8192,4096)))).width).toBe(8192)
  for(const [width,height] of [[0,0],[1024,513],[8194,4097],[65534,32767]])
    await expect(inspectPanorama(photo(jpeg(width,height)))).rejects.toThrow()
  await expect(inspectPanorama({size:20*1024*1024+1} as File)).rejects.toThrow(/20MB/)
})

test('잘린 JPEG, 확장자와 형식이 다른 이미지, 이중 프레임, SVG는 거부한다',async()=>{
  const valid=jpeg(128,64)
  for(const invalid of [photo(valid.slice(0,18)),photo(valid,'image/png'),photo(new Uint8Array([...valid,...valid])),
    new File([valid],'파일.svg',{type:'image/jpeg'}),photo(new TextEncoder().encode('<svg/>'))])
    await expect(inspectPanorama(invalid)).rejects.toThrow()
})

test('PNG 헤더의 과도한 픽셀과 동영상 청크는 디코딩 전에 거부한다',async()=>{
  const header=[137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82]
  const body=[8,6,0,0,0,0,0,0,0]
  const end=[0,0,0,0,73,69,78,68,0,0,0,0]
  const data=[0,0,0,1,73,68,65,84,1,0,0,0,0]
  const frames=[0,0,0,8,97,99,84,76,0,0,0,1,0,0,0,0,0,0,0,0]
  for(const raw of [[...header,0,0,64,0,0,0,32,0,...body,...data,...end],
    [...header,0,0,4,0,0,0,2,0,...body,...frames,...data,...end]])
    await expect(inspectPanorama(photo(Uint8Array.from(raw),'image/png'))).rejects.toThrow()
})

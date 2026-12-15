import {expect,test} from '@playwright/test'
import {crc32,deflateSync} from 'node:zlib'
import {readBuildingCache} from '../src/buildingCache'
import type {XY} from '../src/geo'

// 256픽셀 흑백 합성 타일을 메모리에서만 만든다.
function word(n:number){
  const b=Buffer.alloc(4)
  b.writeUInt32BE(n)
  return b
}
function chunk(type:string,data=Buffer.alloc(0)){
  const bytes=Buffer.concat([Buffer.from(type),data])
  return Buffer.concat([word(data.length),bytes,word(crc32(bytes))])
}
function tileImage(w=256,h=256){
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),
    chunk('IHDR',Buffer.concat([word(w),word(h),Buffer.from([8,0,0,0,0])])),
    chunk('IDAT',deflateSync(Buffer.alloc((w+1)*h))),chunk('IEND')]).toString('base64')
}
const png=tileImage(),created='2026-12-15T05:30:00.000Z'
const file=(data:unknown,name='합성.geojson')=>new File([JSON.stringify(data)],name)
function sample(center:XY=[127,38]){
  const [a,b]=center
  const tiles=(a===127?[55887]:[55887,55888]).flatMap(x=>
    (b===38?[25278,25279]:[25278]).map(y=>({x,y,png})))
  const geometry={type:'Polygon',coordinates:[[[a,b],[a+.0001,b],[a+.0001,b+.0001],[a,b+.0001],[a,b]]]}
  const properties={height:14.25,grnd_flr:4,ugrnd_flr:1,usability:'01000',bld_nm:'제외',dong_nm:'제외',pnu:'제외'}
  return {type:'FeatureCollection',workbench:{version:1,center,tiles,created},features:[{type:'Feature',geometry,properties}]}
}
test('한 장·두 장·네 장의 통합건물 캐시를 열고 렌더링에 필요한 속성만 남긴다',async()=>{
  for(const center of [[127,38],[127,38.002],[127.001,38],[127.001,38.002]] as XY[]){
    const data=sample(center)
    const result=await readBuildingCache(file(data))
    expect(result).toMatchObject({center,tiles:data.workbench.tiles,created})
    expect(result.buildings[0]).toMatchObject({height:14.25,floors:4,below:1,useCode:'01000',name:'',registered:true})
    expect(JSON.stringify(result)).not.toContain('제외')
  }
  const data=sample(),f=data.features[0]
  const geometry={type:'MultiPolygon',coordinates:[f.geometry.coordinates]}
  const result=await readBuildingCache(file({...data,features:[{...f,geometry,properties:{grnd_flr:'3'}}]}))
  expect(result.buildings[0].height).toBeCloseTo(9.6)
})
test('다른 구역 또는 중복·누락된 타일과 URL·손상·과대 이미지를 거절한다',async()=>{
  const data=sample(),{tiles}=data.workbench,[a,b]=tiles
  const cases=[[a],[a,a],[a,b,b],[a,{...b,x:b.x+1}],[a,{...b,y:String(b.y)}]]
  for(const invalid of ['https://example.invalid/제외','data:image/png;base64,'+png,png.slice(0,44),
    png+'AAAA',tileImage(257),tileImage(256,1),'A'.repeat(720000)])cases.push([a,{...b,png:invalid}])
  for(const tiles of cases){
    await expect(readBuildingCache(file({...data,workbench:{...data.workbench,tiles}}))).rejects.toThrow(/타일/)
  }
})
test('파일 형식, 용량, 중심과 생성일이 잘못되면 원문 없이 거절한다',async()=>{
  const data=sample()
  for(const item of [file(data,'제외.json'),new File(['제외{'],'제외.geojson'),
    new File([Uint8Array.of(255,254)],'제외.geojson'),new File([new Uint8Array(5*1024*1024+1)],'제외.geojson'),
    file({...data,type:'제외'}),file({...data,crs:{properties:{name:'EPSG:5186'}}}),
    ...[{version:2},{center:['127',38]},{center:[0,0]},{created:'2026-02-30T12:00:00Z'},{created:'제외'}]
      .map(change=>file({...data,workbench:{...data.workbench,...change}}))]){
    await expect(readBuildingCache(item)).rejects.toThrow(/^(?!.*제외)[가-힣0-9A-Za-z ·.,()]+$/)
  }
})
test('비어 있거나 650건인 캐시, 잘못된 도형과 과도한 좌표를 걸러낸다',async()=>{
  const data=sample(),f=data.features[0],ring=f.geometry.coordinates[0]
  const bad=[{type:'Point',coordinates:ring[0]},{type:'MultiPolygon',coordinates:[]},
    ...[ring.slice(0,4),Array(4).fill(ring[0]),ring.map(([x,y])=>[x+1,y]),ring.map(([x,y])=>[x+.005,y]),
      ring.map(([x,y])=>[String(x),y]),Array(241).fill(ring).flat()].map(r=>({type:'Polygon',coordinates:[r]}))]
  for(const features of [[],Array(650).fill(f),...bad.map(geometry=>[f,{...f,geometry}])]){
    await expect(readBuildingCache(file({...data,features}))).rejects.toThrow()
  }
})

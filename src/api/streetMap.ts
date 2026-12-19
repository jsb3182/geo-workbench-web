import * as T from 'three'
import {tileURL,type XY} from '../core/geo'
import {half,side,type Terrain} from '../features/flood/floodModel'
import {textureGrid,type HeightAt} from '../features/street/streetGround'

export type Backdrop='위성영상'|'기본지도'|'지형'|'건물 타일'|'평면'
export type StreetSurface={points:XY[],terrain?:Terrain,token:string,cache?:HTMLCanvasElement}

// 브라우저에서 조회한 타일만 한 장으로 연결한다. 지역 전환 시 요청을 취소하고 텍스처를 해제한다.
export function streetMap(scene:T.Scene,source:StreetSurface,at:HeightAt,invalidate:()=>void){
  const grid=textureGrid(source.points)
  const geometry=new T.PlaneGeometry(half*2,half*2,side,side).rotateX(-Math.PI/2)
  const pos=geometry.getAttribute('position')
  let low=0
  for(let k=0;k<pos.count;k++){
    const height=at(pos.getX(k),pos.getZ(k))
    pos.setY(k,height);low=Math.min(low,height)
  }
  geometry.setAttribute('uv',new T.BufferAttribute(grid.uv,2))
  geometry.computeVertexNormals()
  const material=new T.MeshLambertMaterial({color:'#b6c8b5'})
  // 자체 지형에는 현장 최저·최고 표고에 맞춘 색을 입혀 위성영상 없이도 기복을 구분한다.
  if(source.terrain&&!source.token){
    const h=source.terrain.heights,base=Math.min(...h),range=Math.max(4,Math.max(...h)-base)
    const colors=new Float32Array(pos.count*3)
    const valley=new T.Color('#7cad9a'),crest=new T.Color('#edd6a1'),middle=new T.Color('#c1d4a0')
    const tint=new T.Color()
    h.forEach((z,i)=>{
      const f=(z-base)/range
      if(z<=0)tint.set('#87bcd1')
      else if(f<.5)tint.lerpColors(valley,middle,f*2)
      else tint.lerpColors(middle,crest,f*2-1)
      tint.toArray(colors,i*3)
    })
    geometry.setAttribute('color',new T.BufferAttribute(colors,3))
    material.color.set('#ffffff')
    material.vertexColors=true
  }
  const ground=new T.Mesh(geometry,material)
  ground.receiveShadow=true
  scene.add(ground)

  const rim:number[]=[]
  const row=side+1
  for(const [start,stride] of [[0,1],[row*side,1],[0,row],[side,row]]){
    for(let i=0;i<side;i++){
      const a=start+i*stride,b=a+stride
      const p=[pos.getX(a),pos.getY(a),pos.getZ(a)],q=[pos.getX(b),pos.getY(b),pos.getZ(b)]
      const u=[p[0],low-4,p[2]],v=[q[0],low-4,q[2]]
      rim.push(...p,...u,...q,...q,...u,...v)
    }
  }
  const sides=new T.BufferGeometry()
  sides.setAttribute('position',new T.Float32BufferAttribute(rim,3))
  scene.add(new T.Mesh(sides,new T.MeshLambertMaterial({color:'#9e8f7b',side:T.DoubleSide})))
  const base=new T.Mesh(new T.BoxGeometry(half*2+1,2,half*2+1),new T.MeshLambertMaterial({color:'#384862'}))
  base.position.y=low-5;scene.add(base)

  const maps=new Map<Backdrop,T.CanvasTexture>()
  if(source.cache){
    const map=new T.CanvasTexture(source.cache)
    map.colorSpace=T.SRGBColorSpace
    maps.set('건물 타일',map)
  }
  let request:AbortController|undefined
  function display(map?:T.CanvasTexture){
    material.map=map??null
    material.color.set(map?'#f4f6ff':'#b6c8b5')
    material.needsUpdate=true
    invalidate()
  }
  async function layer(name:Backdrop){
    request?.abort();request=undefined
    if(name==='지형'||name==='평면'||maps.has(name)){display(maps.get(name));return true}
    if(!source.token||source.cache||name==='건물 타일')return false
    const controller=request=new AbortController()
    const signal=controller.signal
    const {cols,rows,left,top,zoom}=grid
    const timer=setTimeout(()=>controller.abort(),10000)
    try{
      const canvas=document.createElement('canvas')
      canvas.width=cols*256;canvas.height=rows*256
      const ctx=canvas.getContext('2d')!
      const sourceUrl=tileURL(name==='위성영상'?'Satellite':'Base',source.token)
      let offset=0
      async function read(){
        while(offset<cols*rows&&!signal.aborted){
          const i=offset++,x=i%cols,y=Math.floor(i/cols)
          const url=sourceUrl.replace('{z}',String(zoom)).replace('{x}',String(left+x)).replace('{y}',String(top+y))
          const result=await fetch(url,{credentials:'omit',referrerPolicy:'origin',redirect:'error',signal})
          if(!result.ok||!/^image\/(png|jpeg|webp)\b/i.test(result.headers.get('content-type')||''))throw Error()
          const tile=await createImageBitmap(await result.blob())
          try{if(!signal.aborted)ctx.drawImage(tile,x*256,y*256,256,256)}finally{tile.close()}
        }
      }
      await Promise.all(Array.from({length:4},read))
      if(signal.aborted)throw Error()
      const map=new T.CanvasTexture(canvas)
      map.colorSpace=T.SRGBColorSpace;map.anisotropy=4
      maps.set(name,map);display(map)
      return true
    }catch{
      controller.abort()
      if(controller===request)display()
      return false
    }finally{clearTimeout(timer)}
  }
  return {layer,ground,dispose(){
    const active=request;request=undefined;active?.abort()
    maps.forEach(m=>m.dispose());maps.clear()
  }}
}

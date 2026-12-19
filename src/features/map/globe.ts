import type {Feature} from 'geojson'
import {globeFill} from './globeFill'
import {globeScene,type FrameState} from '../scene/sceneRender'
import {tileURL,type XY} from '../../core/geo'

export type Camera={center:XY,zoom:number,bearing:number}
type Options={
  camera:Camera,mode:string,buildings:boolean,tilt:number
  fillNotice:(text:string)=>void
  ready:()=>void, fail:()=>void, effectError:()=>void, click:(p:XY)=>void, move:(p:XY)=>void, changed:(c:Camera)=>void
}
type Frame=HTMLIFrameElement & {mapKey?:()=>string}
const radius=6378137
// MapLibre는 512픽셀 타일을 기준으로 줌을 계산한다.
const unit=(lat:number)=>2*Math.PI*radius*Math.cos(lat*Math.PI/180)/512

export function openGlobe(root:HTMLElement,key:string,options:Options){
  const frame:Frame=document.createElement('iframe')
  frame.className='vworld'
  frame.title='브이월드 3D 지형과 건물'
  frame.referrerPolicy='origin'
  frame.allow="geolocation 'none'"
  frame.mapKey=()=>key
  let camera=options.camera
  let {mode,tilt,buildings}=options
  // 외부 SDK 객체는 이 파일에서만 사용하고 Vue에는 좌표와 상태만 전달한다.
  let C:any,viewer:any,engine:any,handler:any
  let update:ReturnType<typeof globeScene>|undefined
  let pending:FrameState|undefined
  function timeline(frame?:FrameState){
    pending=frame
    try{update?.(frame)}catch{options.effectError()}
  }
  let closed=false,loaded=false,version=0
  let settle=0
  let fill:ReturnType<typeof globeFill>|undefined,allowed=true
  const refresh=()=>{if(!closed&&loaded)fill?.update(camera,buildings&&allowed&&!document.hidden)}
  function automatic(on:boolean){allowed=on;refresh()}
  function moving(){if(!closed)fill?.move()}
  let overlays:any[]=[],shapes:any,pin:any
  let data:Feature[]=[],location:XY|undefined
  let devicePosition:XY|undefined,devicePin:any
  const fail=()=>{if(!closed)options.fail()}
  const timeout=setTimeout(fail,25000)
  function hit(screen:any):XY|undefined{
    const scene=viewer.scene
    const ray=viewer.camera.getPickRay(screen)
    const pos=ray&&scene.globe.pick(ray,scene) || viewer.camera.pickEllipsoid(screen)
    if(!pos)return
    const point=C.Cartographic.fromCartesian(pos)
    return [C.Math.toDegrees(point.longitude),C.Math.toDegrees(point.latitude)]
  }
  function meters(lat:number){
    const {canvas}=viewer.scene
    return unit(lat)*canvas.clientHeight/(2*Math.tan(viewer.camera.frustum.fovy/2))
  }
  // 타일이 나중에 도착해도 사용자가 카메라를 움직이기 전까지 선택한 지점의 중심을 유지한다.
  let fixedView:{position:unknown,direction:unknown}|undefined
  function moved(){
    if(closed||!loaded)return
    if(fixedView&&C.Cartesian3.distance(viewer.camera.positionWC,fixedView.position)<.05&&
      C.Cartesian3.distance(viewer.camera.directionWC,fixedView.direction)<1e-7){
      options.changed(camera)
      refresh()
      return
    }
    fixedView=undefined
    const canvas=viewer.scene.canvas
    const p=hit(new C.Cartesian2(canvas.clientWidth/2,canvas.clientHeight/2))
    if(!p){moving();return}
    const focus=C.Cartesian3.fromDegrees(...p)
    const range=C.Cartesian3.distance(viewer.camera.positionWC,focus)
    camera={center:p,zoom:Math.min(21,Math.max(4,Math.log2(meters(p[1])/Math.max(1,range)))),bearing:C.Math.toDegrees(viewer.camera.heading)}
    options.changed(camera)
    refresh()
  }
  function fly(next:Camera){
    camera=next
    if(!loaded)return
    const [lon,lat]=next.center
    const target=C.Cartesian3.fromDegrees(lon,lat,viewer.scene.globe.getHeight(C.Cartographic.fromDegrees(lon,lat))||0)
    const distance=Math.max(160,meters(lat)/2**next.zoom)
    const orientation=new C.HeadingPitchRange(C.Math.toRadians(next.bearing),C.Math.toRadians(tilt-90),distance)
    viewer.camera.cancelFlight()
    viewer.camera.lookAt(target,orientation)
    viewer.camera.lookAtTransform(C.Matrix4.IDENTITY)
    fixedView={position:C.Cartesian3.clone(viewer.camera.positionWC),direction:C.Cartesian3.clone(viewer.camera.directionWC)}
    viewer.scene.requestRender()
    refresh()
  }
  function layer(next:string){
    mode=next
    if(!loaded)return
    const stack=viewer.imageryLayers
    for(const old of overlays)stack.remove(old,true)
    overlays=[]
    // 지형 위의 기본 영상은 브이월드 엔진에서 제공한다. 문자·도로는 별도 투명 타일이다.
    if(next!=='위성'){
      const name=next==='기본'?'Base':'Hybrid'
      const provider=new C.UrlTemplateImageryProvider({url:tileURL(name,key),minimumLevel:0,maximumLevel:19,credit:'국토교통부 브이월드'})
      overlays.push(stack.addImageryProvider(provider))
    }
    viewer.scene.requestRender()
  }
  function building(on:boolean){
    buildings=on
    if(!loaded)return
    const item=engine.getLayerElement('facility_build')
    if(item)on?item.show():item.hide()
    refresh()
    viewer.scene.requestRender()
  }
  function marker(previous:any,p:XY|undefined,color:unknown){
    if(previous)viewer.entities.remove(previous)
    if(p)return viewer.entities.add({position:C.Cartesian3.fromDegrees(...p),point:{
      pixelSize:13,color,outlineColor:C.Color.WHITE,outlineWidth:3,
      heightReference:C.HeightReference.CLAMP_TO_GROUND,disableDepthTestDistance:Infinity
    }})
  }
  // 검색 결과와 별개로 관리해 지도를 클릭하거나 경로를 다시 그려도 내 위치는 유지한다.
  function device(p?:XY){
    if(closed)return
    devicePosition=p
    if(!loaded)return
    devicePin=marker(devicePin,p,C.Color.TEAL)
    viewer.scene.requestRender()
  }
  function draw(items:Feature[],p?:XY){
    data=items
    location=p
    if(!loaded)return
    const id=++version
    if(shapes)viewer.dataSources.remove(shapes,true)
    shapes=undefined
    pin=marker(pin,p,C.Color.ROYALBLUE)
    if(items.length){
      const clean=items.map(f=>({type:'Feature',properties:{},geometry:f.geometry}))
      C.GeoJsonDataSource.load({type:'FeatureCollection',features:clean},{clampToGround:true,stroke:C.Color.ROYALBLUE,fill:C.Color.ROYALBLUE.withAlpha(.26)}).then((source:any)=>{
        if(closed||version!==id)return
        shapes=source
        viewer.dataSources.add(source)
      }).catch(()=>{if(!closed&&version===id)fail()})
    }
    viewer.scene.requestRender()
  }
  async function sample(points:XY[]){
    const fail=()=>Error('브이월드 지형 높이를 모두 확인하지 못했습니다. 지도가 뜬 뒤 재시도하거나 위치를 옮기세요.')
    if(!loaded||closed||points.length!==6561)throw fail()
    const provider=viewer.scene.terrainProvider||viewer.terrainProvider||viewer.scene.globe.terrainProvider
    if(!provider||provider instanceof C.EllipsoidTerrainProvider)throw fail()
    // 타일이 비어 있으면 한 단계 낮은 지형으로 전 구역을 다시 읽는다. 결측값에 0을 대입하지 않는다.
    for(const level of [14,13]){
      if(closed)throw fail()
      let timer=0
      try{
        const pts=points.map(([x,y])=>C.Cartographic.fromDegrees(x,y))
        const samples=await Promise.race([C.sampleTerrain(provider,level,pts),
          new Promise((_,reject)=>{timer=window.setTimeout(()=>reject(fail()),10000)})])
        const heights=Float64Array.from(samples,(p:any)=>Number.isFinite(p?.height)?p.height:NaN)
        if(!closed&&heights.length===points.length&&heights.every(Number.isFinite)&&heights.some(v=>v!==0))
          return {heights,level}
      }catch{/* 허용된 다음 단계까지만 시도한다. */}finally{clearTimeout(timer)}
    }
    throw fail()
  }
  frame.onload=()=>{
    if(closed)return
    delete frame.mapKey
    const sdk=frame.contentWindow as any
    const vw=sdk.vw
    if(!vw?.Map){fail();return}
    try{
      vw.ws3dInitCallBack=()=>{
        if(closed||loaded)return
        try{
          C=sdk.Cesium
          viewer=sdk.viewer||sdk.ws3d?.viewer
          if(!viewer?.scene||!C)throw Error()
          viewer.scene.renderError.addEventListener(fail)
          handler=new C.ScreenSpaceEventHandler(viewer.scene.canvas)
          handler.setInputAction((e:any)=>{const p=hit(e.position);if(p)options.click(p)},C.ScreenSpaceEventType.LEFT_CLICK)
          handler.setInputAction((e:any)=>{const p=hit(e.endPosition);if(p)options.move(p)},C.ScreenSpaceEventType.MOUSE_MOVE)
          // 엔진의 첫 카메라 이동이 등록된 다음 목표 지점을 기준으로 시점을 맞춘다.
          settle=window.setTimeout(()=>{
            if(closed)return
            try{
              loaded=true
              fill=globeFill(C,viewer,options.fillNotice)
              document.addEventListener('visibilitychange',refresh)
              viewer.camera.moveStart?.addEventListener(moving)
              fly(camera)
              viewer.camera.moveEnd.addEventListener(moved)
              layer(mode)
              building(buildings)
              draw(data,location)
              if(devicePosition)device(devicePosition)
              try{
                update=globeScene(C,viewer,options.effectError)
                timeline(pending)
              }catch{options.effectError()}
              clearTimeout(timeout)
              options.ready()
            }catch{fail()}
          },350)
        }catch{fail()}
      }
      engine=new vw.Map()
      const initPosition=new vw.CameraPosition(new vw.CoordZ(...camera.center,1100),new vw.Direction(0,-90,0))
      engine.setOption({mapId:'vmap',initPosition,logo:true,navigation:false})
      engine.setMapId('vmap')
      engine.setInitPosition(initPosition)
      engine.setLogoVisible(true)
      engine.setNavigationZoomVisible(false)
      engine.start()
    }catch{fail()}
  }
  frame.src=new URL('vworld.html',document.baseURI).href
  root.append(frame)
  return {fly,layer,building,automatic,draw,device,timeline,sample,tilt:(v:number)=>{tilt=v;fly(camera)},
    view:()=>camera,
    close(){
      closed=true
      document.removeEventListener('visibilitychange',refresh)
      fill?.close()
      fill=undefined
      devicePosition=devicePin=undefined
      try{update?.()}catch{/* 엔진 자체가 종료 중인 경우도 프레임을 정리한다. */}
      update=pending=undefined
      clearTimeout(timeout)
      clearTimeout(settle)
      frame.onload=null
      delete frame.mapKey
      try{handler?.destroy();if(viewer&&!viewer.isDestroyed?.())viewer.destroy()}finally{frame.remove()}
    }
  }
}

import type {Camera} from './globe'
import type {GlobeShape} from './globeShape'
import {windowPrimitive} from './globeWindows'
import {readScene} from './globeDepth'

// 지도 한 개마다 작업자와 보완 레이어를 하나씩 관리한다. 원본 건물 레이어와 검색·침수 자료를 건드리지 않는다.
export function globeFill(C:any,viewer:any,report:(note:string)=>void){
  let glass:any
  let task:Worker|undefined,overlay:any,timer=0,serial=0,closed=false
  let stopRead:(()=>void)|undefined
  const {scene}=viewer
  let late=false,lastView:Camera|undefined
  // 멈춘 뒤 배경 타일이 다시 도착하면 기존 보완층을 걷어 내고 원본 깊이로 한 번 더 판독한다.
  const unlisten=scene.globe.tileLoadProgressEvent?.addEventListener((waiting:number)=>{
    if(closed||!lastView||!overlay)return
    if(waiting>0)late=true
    else if(late)update(lastView,true,true)
  })
  function remove(group:any){
    if(!group)return
    group.show=false
    try{viewer.dataSources.remove(group,true);scene.requestRender()}catch{/* 지도가 이미 닫혔다. */}
  }
  function dropWorker(){
    task?.terminate()
    task=undefined
  }
  function stop(release=false){
    serial++
    late=false
    lastView=undefined
    clearTimeout(timer)
    stopRead?.()
    stopRead=undefined
    if(release)dropWorker()
    else task?.postMessage({id:serial})
    if(glass){
      try{scene.primitives.remove(glass)}catch{/* 지도 종료와 겹칠 수 있다. */}
      glass=undefined
    }
    remove(overlay)
    overlay=undefined
    report('')
  }
  function update(camera:Camera,enabled:boolean,recheck=false){
    if(closed)return
    const [lon,lat]=camera.center
    if(!enabled||!(camera.zoom>=15&&lon>=124&&lon<132.5&&lat>=32&&lat<40)){
      stop(true)
      return
    }
    stop()
    const id=serial
    if(!recheck)lastView=camera
    if(!scene.pickPositionSupported||!scene.cartesianToCanvasCoordinates||!C.CustomDataSource||!C.PolygonHierarchy){
      report('깊이 판독 미지원')
      return
    }
    const current=()=>!closed&&serial===id
    const error=(note='공개 자료 확인 실패')=>{
      if(!current())return
      stop(true)
      report(note)
    }
    function inspect(shapes:GlobeShape[],waits=0){
      if(!current())return
      if(scene.globe.tilesLoaded===false){
        if(waits===2)report('지형 대기 중')
        if(waits>=55){error('지형 미수신');return}
        timer=window.setTimeout(()=>inspect(shapes,waits+1),220)
        return
      }
      if(!shapes.length){report('공개 외곽 없음');return}
      try{
        stopRead=readScene(C,viewer,shapes,(group,count,known,faces)=>{
          if(!current())return
          if(scene.globe.tilesLoaded===false){inspect(shapes,waits+1);return}
          if(!count){report(known?'추가 없음':'지면 판독 보류');return}
          overlay=group
          Promise.resolve(viewer.dataSources.add(group)).then(()=>{
            if(!current()){remove(group);return}
            if(scene.primitives&&camera.zoom>=16){
              const detail=windowPrimitive(C,faces)
              if(detail){
                try{glass=scene.primitives.add(detail)}catch{detail.destroy?.()}
              }
            }
            scene.requestRender()
            report('자동 보완 '+count+'개')
          }).catch(()=>error('입체 표시 실패'))
        },()=>error('지면 판독 보류'))
      }catch{error('지면 판독 보류')}
    }
    timer=window.setTimeout(()=>{
      if(!current())return
      report('건물 대조 중')
      try{
        task??=new Worker(new URL('./globe.worker.ts',import.meta.url),{type:'module'})
        task.onmessage=({data})=>{
          if(!current()||data.id!==id)return
          clearTimeout(timer)
          if(!Array.isArray(data.shapes)||data.shapes.length>300){error();return}
          inspect(data.shapes)
        }
        task.onerror=()=>error()
        task.onmessageerror=()=>error()
        timer=window.setTimeout(()=>error(),26000)
        task.postMessage({id,center:[lon,lat]})
      }catch{error()}
    },700)
  }
  return {update,move:()=>stop(),close(){closed=true;unlisten?.();stop(true)}}
}

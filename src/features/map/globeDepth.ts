import type {Facade} from './globeWindows'
import type {XY} from '../../core/geo'
import type {GlobeShape} from './globeShape'

// 동일한 화면 위치의 지면과 깊이 버퍼를 비교한다. 가려진 점, 지형 미수신, 화면 밖은 채우지 않는다.
export function visibleGround(C:any,scene:any,p:XY){
  const z=scene.globe.getHeight(C.Cartographic.fromDegrees(...p))
  if(!Number.isFinite(z)||z< -200||z>3000)return
  const ground=C.Cartesian3.fromDegrees(...p,z)
  const at=scene.cartesianToCanvasCoordinates(ground)
  if(!at||!(at.x>=1&&at.y>=1&&at.x<scene.canvas.clientWidth-1&&at.y<scene.canvas.clientHeight-1))return
  const point=scene.pickPosition(at)
  if(!point)return
  const dz=Math.abs(C.Cartographic.fromCartesian(point).height-z)
  const distance=C.Cartesian3.distance(point,ground)
  if(!Number.isFinite(dz)||!Number.isFinite(distance))return
  return dz>1.25||distance>3.5?null:z
}

const finishes=['#cdc4ae','#adc1c6','#d3c8bd','#b7c9bf','#c1c3ce','#d2b8a4']
function polygon(C:any,scene:any,shape:GlobeShape,levels:number[]){
  const {rings,height}=shape
  const [outer,...holes]=rings
  const positions=(ring:XY[])=>C.Cartesian3.fromDegreesArray(ring.flat())
  const hierarchy=new C.PolygonHierarchy(positions(outer),holes.map(h=>new C.PolygonHierarchy(positions(h))))
  // 경사지의 지붕은 수평을 유지하고 바닥만 최저 기초점까지 내려 뜨는 면을 줄인다.
  const ground=[...levels]
  for(const p of outer){
    const z=scene.globe.getHeight(C.Cartographic.fromDegrees(...p))
    if(Number.isFinite(z)&&z>=-200&&z<=3000)ground.push(z)
  }
  const base=Math.min(...ground),top=Math.max(...ground)
  if(top-base>Math.max(5,height))return
  const roof=Math.max(top+.3,levels.reduce((a,b)=>a+b)/levels.length+height)
  const index=Math.abs(Math.round((outer[0][0]+outer[0][1])*1e6))%finishes.length
  const polygon={hierarchy,height:roof,extrudedHeight:base-.45,material:C.Color.fromCssColorString(finishes[index]),
    closeBottom:false,outline:false}
  return {polygon,face:{ring:outer,base:levels[0],roof}}
}

// 프레임당 읽기 횟수와 시간을 함께 제한한다. 모든 검사를 마치기 전엔 자체 도형을 올리지 않는다.
export function readScene(C:any,viewer:any,shapes:GlobeShape[],done:(group:any,count:number,known:number,faces:Facade[])=>void,fail:()=>void){
  const group=new C.CustomDataSource('공개 외곽 자동 보완')
  const {scene}=viewer,faces:Facade[]=[]
  let next=0,count=0,known=0,frame=0
  function batch(){
    try{
      const start=performance.now()
      let checked=0
      while(next<shapes.length&&checked++<16&&performance.now()-start<7){
        const shape=shapes[next++],levels:number[]=[]
        for(const p of shape.probes){
          const z=visibleGround(C,scene,p)
          if(z===null){known++;break}
          if(z===undefined)break
          levels.push(z)
        }
        if(levels.length!==3)continue
        known++
        const block=polygon(C,scene,shape,levels)
        if(!block)continue
        group.entities.add({polygon:block.polygon})
        if(faces.length<65)faces.push(block.face)
        count++
      }
      if(next===shapes.length)done(group,count,known,faces)
      else frame=requestAnimationFrame(batch)
    }catch{fail()}
  }
  frame=requestAnimationFrame(batch)
  return ()=>cancelAnimationFrame(frame)
}

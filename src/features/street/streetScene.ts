import * as T from 'three'
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js'
import {town} from './town'
import {flat,groundAt,type HeightAt} from './streetGround'
import {streetMap,type StreetSurface} from '../../api/streetMap'
import {half} from '../flood/floodModel'
import {walkers} from './walkers'
import {poseAt,type Building,type Path} from './streetData'
import {schoolPath,type RouteAction,type RouteState} from './schoolPath'
import {schoolTrail} from './schoolTrail'

export type View='거리 상세'|'도시 전경'|'보행 시점'
// 첫 자세를 한 번만 채우고 시간이 흐른 경우에만 관절 행렬을 다시 전송한다.
export function streetMotion(scene:T.Scene,paths:Path[],demo:boolean,at:HeightAt){
  const step=paths.length?walkers(scene,paths,demo,at):undefined
  let seconds=0
  step?.(0)
  return (playing:boolean,elapsed:number)=>{
    if(!playing||!step)return false
    if(elapsed>0){
      seconds+=elapsed
      step(seconds)
    }
    return true
  }
}

export function streetScene(host:HTMLElement,buildings:Building[]|null,select:(b?:Building)=>void,surface?:StreetSurface,routeChanged?:(state:RouteState)=>void){
  const renderer=new T.WebGLRenderer({antialias:true,powerPreference:'high-performance'})
  const canvas=renderer.domElement
  renderer.setPixelRatio(Math.min(1.5,window.devicePixelRatio))
  renderer.shadowMap.enabled=true
  // 방향광과 그림자를 만드는 물체가 고정된 동안에는 카메라가 움직여도 그림자를 재사용한다.
  renderer.shadowMap.autoUpdate=false
  renderer.shadowMap.type=T.PCFShadowMap
  const scene=new T.Scene()
  const camera=new T.PerspectiveCamera(52,1,.14,1600)
  const controls=new OrbitControls(camera,canvas)
  controls.minDistance=2;controls.maxDistance=610;controls.maxPolarAngle=Math.PI*.493
  const sun=new T.DirectionalLight('#ffedd3',2.4)
  sun.position.set(50,82,30)
  sun.castShadow=true
  sun.shadow.mapSize.set(2048,2048)
  sun.shadow.bias=-.00015;sun.shadow.normalBias=.035
  const hemi=new T.HemisphereLight('#e2efff','#ffe1d0',1.82)
  const fog=scene.fog=new T.Fog('#e5eff5',70,375)
  scene.add(sun,sun.target,hemi)
  const sky=new T.Mesh(new T.SphereGeometry(1100,32,20),new T.ShaderMaterial({
    side:T.BackSide,depthWrite:false,
    uniforms:{sky:{value:new T.Color()},horizon:{value:fog.color}},
    vertexShader:'varying float altitude;void main(){altitude=position.y/1100.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:`varying float altitude;uniform vec3 sky;uniform vec3 horizon;
    void main(){gl_FragColor=vec4(mix(horizon,sky,smoothstep(-.08,.7,altitude)),1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    }`
  }))
  scene.add(sky)
  let playing=false,last=0,raf=0,closed=false,lost=false
  let view:View='거리 상세'
  function invalidate(){
    if(!closed&&!lost&&!document.hidden&&!raf)raf=requestAnimationFrame(draw)
  }
  const at=surface?.terrain?groundAt(surface.terrain.heights):flat
  const ground=surface?streetMap(scene,surface,at,invalidate):undefined
  const group=new T.Group()
  scene.add(group)
  const city=town(group,buildings,at)
  const motion=streetMotion(scene,city.paths,!buildings,at)
  const clip=[new T.Plane(new T.Vector3(1,0,0),half),new T.Plane(new T.Vector3(-1,0,0),half),
    new T.Plane(new T.Vector3(0,0,1),half),new T.Plane(new T.Vector3(0,0,-1),half)]
  if(ground){
    renderer.localClippingEnabled=true
    group.traverse(obj=>{
      if(obj instanceof T.Mesh){
        obj.material.clippingPlanes=clip
        obj.material.clipShadows=true
      }
    })
  }
  const highlight=new T.MeshBasicMaterial({color:'#ffc535',transparent:true,opacity:.55,
    polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2,clippingPlanes:ground?clip:null})
  let mark:T.Mesh|undefined
  function clear(){
    if(mark)group.remove(mark)
    focused=false
    highlight.opacity=.55
    mark=undefined;select();invalidate()
  }
  const path=schoolPath(city.footprints.map(f=>f.data),ground?half:115)
  const pathHeight=ground?at:(x:number,z:number)=>Math.abs(x)>5.5&&Math.abs(z)>5.5?.13:0
  const showPath=schoolTrail(scene,camera,pathHeight)
  const plane=new T.Plane(new T.Vector3(0,1,0),0)
  let reportAt=0
  function publish(){
    const state=path.state
    showPath(state,path.mode==='walk')
    routeChanged?.(state)
    invalidate()
  }
  function drawing(on:boolean){
    controls.enableRotate=!on
    controls.screenSpacePanning=!on
    controls.zoomToCursor=on
    controls.mouseButtons.LEFT=on?T.MOUSE.PAN:T.MOUSE.ROTATE
    controls.touches.ONE=on?T.TOUCH.PAN:T.TOUCH.ROTATE
  }
  function route(action:RouteAction){
    clear()
    const previous=path.mode
    path.action(action)
    if(action==='exit'){
      drawing(false)
      preset('거리 상세')
    }else if(path.mode!==previous){
      const editing=path.mode==='edit'
      drawing(editing)
      controls.enabled=path.mode!=='walk'
      view='거리 상세'
      fog.near=380;fog.far=900
      if(editing){
        // 북쪽을 위로 본다. 휠로 확대하고 한 손가락 또는 왼쪽 버튼으로 이동한다.
        const height=(ground?115:68)/Math.tan(26*Math.PI/180)
        camera.position.set(0,height,.001);controls.target.set(0,0,0)
        controls.update()
      }
    }
    last=reportAt=0;resize();publish()
  }
  function seek(meters:number){
    if(!path.state.length||!Number.isFinite(meters))return
    clear()
    path.seek(meters)
    drawing(false);controls.enabled=false
    view='거리 상세';last=reportAt=0
    resize();publish()
  }
  const trail=buildings?city.paths[0]:{x:8.52,z:31,dx:0,dz:-75}
  const ray=new T.Raycaster(),down=new T.Vector2()
  let pointer:number|undefined
  function start(e:PointerEvent){
    pointer=e.isPrimary&&e.button===0?e.pointerId:undefined
    down.set(e.clientX,e.clientY)
  }
  function end(e:PointerEvent){
    if(e.pointerId!==pointer)return
    pointer=undefined
    if(Math.hypot(e.clientX-down.x,e.clientY-down.y)>4)return
    const r=canvas.getBoundingClientRect()
    ray.setFromCamera(new T.Vector2((e.clientX-r.left)/r.width*2-1,1-(e.clientY-r.top)/r.height*2),camera)
    clear()
    if(path.mode==='edit'){
      const p=ground?ray.intersectObject(ground.ground,false)[0]?.point:ray.ray.intersectPlane(plane,new T.Vector3())
      path.pick(p?[p.x,p.z]:undefined)
      publish()
      return
    }
    if(!group.visible)return
    const item=city.pick(ray,ground?.ground)
    if(item){
      mark=new T.Mesh(item.mesh.geometry,highlight)
      group.add(mark);select(item.data)
    }
  }
  let distance=0
  function walk(){
    const {x,z,angle}=poseAt(trail,distance)
    const curb=!buildings&&Math.abs(z)>5.5?.13:0
    const aheadX=x+Math.sin(angle)*16-(buildings?0:2),aheadZ=z+Math.cos(angle)*16
    camera.position.set(x,at(x,z)+1.65+curb+.023*Math.sin(distance*9),z)
    camera.lookAt(aheadX,at(aheadX,aheadZ)+3.58,aheadZ)
  }
  function preset(next:View){
    if(next==='보행 시점'&&!trail)return
    view=next
    const far=next==='도시 전경'
    controls.enabled=next!=='보행 시점'
    const radius=far?185:buildings?100:52
    Object.assign(sun.shadow.camera,{left:-radius,right:radius,top:radius,bottom:-radius,near:.1,far:600})
    sun.shadow.camera.updateProjectionMatrix()
    renderer.shadowMap.needsUpdate=true
    sun.position.set(75,123,45).multiplyScalar(far||buildings?2:1)
    fog.near=far?410:buildings?160:65;fog.far=far?730:buildings?520:290
    if(!controls.enabled){distance=buildings?0:18;walk()}
    else{
      if(far){
        if(buildings){
          camera.position.set(243,310,358);controls.target.set(0,-15,0)
        }else{
          camera.position.set(199,181,250);controls.target.set(0,-26,-21)
        }
      }else if(buildings){
        camera.position.set(62,Math.max(84,at(62,92)+52),92);controls.target.set(0,5,0)
      }else{
        camera.position.set(1.5,5.2,14.8);controls.target.set(-3.6,2.65,-7.7)
      }
      controls.update()
    }
    invalidate()
  }
  let focused=false
  function frameBuilding(){
    if(!mark||!ground||path.mode!=='street')return
    const bounds=new T.Box3().setFromObject(mark)
    // 지도 가장자리에서는 잘리지 않고 보이는 부분을 중심에 둔다.
    bounds.min.x=Math.max(-half,bounds.min.x);bounds.max.x=Math.min(half,bounds.max.x)
    bounds.min.z=Math.max(-half,bounds.min.z);bounds.max.z=Math.min(half,bounds.max.z)
    if(bounds.isEmpty())return
    bounds.getCenter(controls.target)
    const angle=Math.atan(Math.tan(T.MathUtils.degToRad(camera.fov/2))*Math.min(1,camera.aspect))
    const radius=bounds.getSize(new T.Vector3()).length()/2
    const distance=T.MathUtils.clamp(1.29*radius/Math.sin(angle),12,controls.maxDistance)
    camera.position.copy(controls.target).addScaledVector(new T.Vector3(.55,.78,1).normalize(),distance)
    fog.near=Math.max(fog.near,distance);fog.far=fog.near+360
    controls.update();invalidate()
  }
  function focus(){
    if(!mark||!ground||path.mode!=='street')return
    preset('거리 상세')
    focused=true
    highlight.opacity=.2
    resize()
  }
  function night(on:boolean){
    sky.material.uniforms.sky.value.set(on?'#233769':'#70b9ec')
    fog.color.set(on?'#efab95':'#edf3fa')
    hemi.color.set(on?'#acbaff':'#e2efff');hemi.intensity=on?.79:1.72
    sun.color.set(on?'#ffa865':'#ffeed9');sun.intensity=on?.82:2.3
    renderer.shadowMap.needsUpdate=true
    city.night(on);invalidate()
  }
  let width=0,height=0
  function resize(){
    const w=Math.max(1,host.clientWidth),h=Math.max(1,host.clientHeight)
    // 같은 크기로 setSize를 호출해도 캔버스 버퍼가 초기화된다.
    if(width!==w||height!==h){
      renderer.setSize(w,h)
      width=w;height=h
    }
    camera.aspect=w/h
    camera.fov=view==='도시 전경'?Math.max(52,2*Math.atan(.6/camera.aspect)*180/Math.PI):52
    camera.updateProjectionMatrix()
    if(focused)frameBuilding()
    invalidate()
  }
  function draw(now:number){
    raf=0
    const elapsed=last?Math.min(.1,(now-last)/1000):0
    const moving=motion(playing,elapsed)
    if(moving&&elapsed>0){
      renderer.shadowMap.needsUpdate=true
      if(path.mode==='street'&&view==='보행 시점'){distance+=elapsed*1.32;walk()}
    }
    let state=path.state
    if(state.walking){
      path.advance(elapsed)
      state=path.state
      showPath(state,true)
      if(!state.walking||now-reportAt>=80){
        routeChanged?.(state)
        reportAt=now
      }
    }
    last=now
    if(ground&&controls.enabled)camera.position.y=Math.max(camera.position.y,at(camera.position.x,camera.position.z)+1.65)
    sky.position.copy(camera.position)
    renderer.render(scene,camera)
    if(moving||state.walking)invalidate()
  }
  function visibility(){
    if(document.hidden||lost){cancelAnimationFrame(raf);raf=0;last=0}
    else invalidate()
  }
  // 복원 직후에는 재생을 멈춘 장면도 한 번 그린다.
  function suspend(){lost=true;visibility()}
  function restore(){lost=false;renderer.shadowMap.needsUpdate=true;visibility()}
  canvas.addEventListener('webglcontextlost',suspend)
  canvas.addEventListener('webglcontextrestored',restore)
  canvas.addEventListener('pointerdown',start)
  canvas.addEventListener('pointerup',end)
  controls.addEventListener('change',invalidate)
  document.addEventListener('visibilitychange',visibility)
  host.appendChild(canvas)
  const observer=new ResizeObserver(resize)
  observer.observe(host)
  night(false);preset('거리 상세');resize();visibility()
  return {
    hasTerrain:!!surface?.terrain,hasBuildings:city.footprints.length>0,canWalk:!!trail,night,clear,layer:ground?.layer,
    evidence(on:boolean){city.tint(on);invalidate()},
    buildings(on:boolean){group.visible=on;renderer.shadowMap.needsUpdate=true;clear()},
    route,seek,focus,
    view(next:View){
      if(path.mode!=='street'){path.action('exit');drawing(false);publish()}
      clear();preset(next);resize()
    },
    play(on:boolean){if(playing!==on){playing=on;last=0;invalidate()}},
    dispose(){
      closed=true
      cancelAnimationFrame(raf)
      canvas.removeEventListener('webglcontextlost',suspend)
      canvas.removeEventListener('webglcontextrestored',restore)
      controls.removeEventListener('change',invalidate)
      observer.disconnect();controls.dispose()
      document.removeEventListener('visibilitychange',visibility)
      canvas.removeEventListener('pointerdown',start)
      canvas.removeEventListener('pointerup',end)
      ground?.dispose()
      highlight.dispose()
      city.dispose()
      scene.traverse(item=>{
        if(item instanceof T.Mesh){
          item.geometry.dispose();item.material.dispose()
          if(item instanceof T.InstancedMesh)item.dispose()
        }
      })
      sun.shadow.dispose()
      renderer.dispose();renderer.forceContextLoss();canvas.remove()
    }
  }
}

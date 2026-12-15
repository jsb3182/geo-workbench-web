import * as T from 'three'
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js'
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import {side,spacing,half,wetDepth,wetChange,type District,type DepthFrame} from './floodModel'

import {placeLabels,type Point,type Label} from './floodPoints'
import type {TimingMode} from './floodTiming'

export const hues=['#77def3','#209be6','#1458ca','#322082']
export const changeHues={added:'#ed530b',removed:'#1748bb',deeper:'#ffba41',shallower:'#44d8f4',similar:'#9373bc'}
const changeColors={
  added:new T.Color(changeHues.added),removed:new T.Color(changeHues.removed),deeper:new T.Color(changeHues.deeper),
  shallower:new T.Color(changeHues.shallower),similar:new T.Color(changeHues.similar)
}
const scale=['#91e6fc','#32b9e2','#0b78cf','#2843ac','#29185d']
export const timeHues={first:[...scale].reverse(),duration:scale}
const timeColors=scale.map(c=>new T.Color(c))
export type TimeMap={mode:TimingMode,cells:Int8Array,endWet?:Uint8Array}
const waterColors=hues.map(c=>new T.Color(c))

// 좌표는 선택 중심으로부터 동쪽과 남쪽 거리다. 수직축만 3D의 Y축으로 바꾼다.
export function floodScene(host:HTMLElement,d:District,pick:(i:number)=>void,place:(labels:Label[])=>void){
  const renderer=new T.WebGLRenderer({antialias:true,alpha:true})
  renderer.setPixelRatio(Math.min(1.6,devicePixelRatio))
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=T.PCFShadowMap
  renderer.localClippingEnabled=true
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(40,1,1,3200)
  const canvas=renderer.domElement
  const controls=new OrbitControls(camera,canvas)
  controls.maxPolarAngle=1.4;controls.minDistance=42;controls.maxDistance=1700
  const low=Math.min(...d.heights),high=Math.max(...d.heights)
  const elevated=(a:number)=>a-low
  const top=high-low
  const size=half*2,row=side+1
  const plane=new T.PlaneGeometry(size,size,side,side).rotateX(-Math.PI/2)
  const pos=plane.getAttribute('position')
  const tint=new T.Color(),colors=new Float32Array(pos.count*3)
  for(let i=0;i<pos.count;i++){
    const z=elevated(d.heights[i])
    pos.setY(i,z)
    tint.set('#94ad92').lerp(new T.Color('#e1d6b0'),z/Math.max(.1,top)).toArray(colors,i*3)
  }
  plane.setAttribute('color',new T.BufferAttribute(colors,3))
  plane.computeVertexNormals()
  const terrain=new T.Mesh(plane,new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide}))
  terrain.receiveShadow=true
  scene.add(terrain)
  const sides:number[]=[]
  for(const [start,step] of [[0,1],[side,row],[row*side,1],[0,row]]){
    for(let k=0;k<side;k++){
      const i=start+step*k,j=i+step
      const a=[pos.getX(i),pos.getY(i),pos.getZ(i)],b=[pos.getX(j),pos.getY(j),pos.getZ(j)]
      const u=[a[0],-5,a[2]],v=[b[0],-5,b[2]]
      sides.push(...a,...u,...b,...b,...u,...v)
    }
  }
  const edge=new T.BufferGeometry()
  edge.setAttribute('position',new T.Float32BufferAttribute(sides,3))
  scene.add(new T.Mesh(edge,new T.MeshLambertMaterial({color:'#827866',side:T.DoubleSide})))
  const base=new T.Mesh(new T.BoxGeometry(size+1,3,size+1),new T.MeshLambertMaterial({color:'#455263'}))
  base.position.y=-6.5;scene.add(base)
  const clip=[new T.Plane(new T.Vector3(1,0,0),half),new T.Plane(new T.Vector3(-1,0,0),half),
    new T.Plane(new T.Vector3(0,0,1),half),new T.Plane(new T.Vector3(0,0,-1),half)]
  const at=(x:number,z:number)=>{
    const u=Math.min(side,Math.max(0,(x+half)/spacing)),v=Math.min(side,Math.max(0,(z+half)/spacing))
    const a=Math.min(side-1,Math.floor(u)),b=Math.min(side-1,Math.floor(v)),i=a+b*row
    return T.MathUtils.lerp(T.MathUtils.lerp(pos.getY(i),pos.getY(i+1),u-a),
      T.MathUtils.lerp(pos.getY(i+row),pos.getY(i+row+1),u-a),v-b)
  }
  // 지면에 맞춰 기초를 내리고 지붕은 수평으로 둔다. 층수 미상은 낮은 윤곽으로 구분한다.
  const blocks=d.buildings.map(({rings:[ring,...holes],height})=>{
    const path=(r:number[][])=>r.map(([x,z])=>new T.Vector2(x,-z))
    const outline=new T.Shape(path(ring))
    outline.holes=holes.map(r=>new T.Path(path(r)))
    const g=new T.ExtrudeGeometry(outline,{depth:1,bevelEnabled:false}).rotateX(-Math.PI/2)
    const vertices=g.getAttribute('position')
    const roofs=Math.max(...ring.map(([x,z])=>at(x,z)))+(height??0)
    const rgb=new Float32Array(vertices.count*3)
    for(let i=0;i<vertices.count;i++){
      const ground=at(vertices.getX(i),vertices.getZ(i))
      const roof=vertices.getY(i)>.5
      vertices.setY(i,roof?(height?roofs:ground+.45):ground-1)
      const uv=g.getAttribute('uv')
      if(!height||Math.abs(g.getAttribute('normal').getY(i))>.8)uv.setXY(i,0,0)
      else uv.setXY(i,uv.getX(i)/3.1,(vertices.getY(i)-roofs)/3.2)
      tint.set(!height?'#899496':g.getAttribute('normal').getY(i)>.8?'#fff9e8':'#c3cdd1').toArray(rgb,i*3)
    }
    g.setAttribute('color',new T.BufferAttribute(rgb,3));g.computeVertexNormals()
    return g
  })
  let buildings:T.Mesh|undefined,wall:T.CanvasTexture|undefined
  if(blocks.length){
    const tile=document.createElement('canvas')
    tile.width=tile.height=64
    const ctx=tile.getContext('2d')!
    ctx.fillStyle='#ffffff';ctx.fillRect(0,0,64,64)
    ctx.fillStyle='#9eb5c9';ctx.fillRect(9,14,46,33)
    ctx.fillStyle='#8093a6';ctx.fillRect(9,14,46,5)
    ctx.fillStyle='#fff';ctx.fillRect(31,14,2,33)
    wall=new T.CanvasTexture(tile);wall.colorSpace=T.SRGBColorSpace
    wall.wrapS=wall.wrapT=T.RepeatWrapping
    buildings=new T.Mesh(mergeGeometries(blocks),new T.MeshLambertMaterial({map:wall,vertexColors:true,clippingPlanes:clip}))
    buildings.castShadow=buildings.receiveShadow=true
    scene.add(buildings)
    blocks.forEach(g=>g.dispose())
  }
  const sun=new T.DirectionalLight('#fff6e6',2.18)
  sun.position.set(-220,480,170)
  sun.castShadow=true;sun.shadow.mapSize.set(2048,2048)
  Object.assign(sun.shadow.camera,{left:-255,right:255,top:255,bottom:-255,near:.1,far:950})
  sun.shadow.camera.updateProjectionMatrix();sun.shadow.bias=-.00015;sun.shadow.normalBias=.08
  scene.add(sun,new T.HemisphereLight('#e1edff','#fff3e1',1.85))
  // 각 셀의 꼭짓점에서 지형을 따라 수심만큼 올리고 건물과 마른 셀은 그리지 않는다.
  const water=new T.BufferGeometry()
  const positions=new T.BufferAttribute(new Float32Array(side*side*90),3)
  const shades=new T.BufferAttribute(new Float32Array(side*side*90),3)
  water.setAttribute('position',positions);water.setAttribute('color',shades);water.setDrawRange(0,0)
  const lake=new T.Mesh(water,new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1}))
  lake.frustumCulled=false;scene.add(lake)
  const offsets=[0,row,1,1,row,row+1]
  const render=()=>renderer.render(scene,camera)
  function show(frame?:DepthFrame,comparison?:DepthFrame,timing?:TimeMap){
    let count=0
    if(frame)for(let i=0;i<frame.depth.length;i++){
      const depth=frame.depth[i]
      let c:T.Color
      if(timing){
        const band=timing.cells[i]
        if(band<0||(timing.endWet&&!timing.endWet[i]))continue
        c=timeColors[timing.mode==='first'?timeColors.length-1-band:band]
      }else if(comparison){
        const key=wetChange(depth,comparison.depth[i])
        if(key==='dry')continue
        c=changeColors[key]
      }else{
        if(depth<wetDepth)continue
        c=waterColors[depth<.1?0:depth<.3?1:depth<.5?2:3]
      }
      const p=i+Math.floor(i/side)
      function vertex(k:number,h:number,shade=1){
        positions.setXYZ(count,pos.getX(p+k),pos.getY(p+k)+h+.025,pos.getZ(p+k))
        shades.setXYZ(count,c.r*shade,c.g*shade,c.b*shade);count++
      }
      // 증감·시간 지도는 수심을 높이로 표현하지 않고 지형 위에 색을 입힌다.
      for(const k of offsets)vertex(k,comparison||timing?0:depth)
      if(comparison||timing)continue
      // 높이 차가 있는 인접 수면과 지형 가장자리 사이를 잇는다.
      const join=(a:number,b:number,other:number)=>{
        const min=other<wetDepth?0:other
        if(min>=depth)return
        vertex(a,depth,.83);vertex(a,min,.68);vertex(b,depth,.83)
        vertex(b,depth,.83);vertex(a,min,.68);vertex(b,min,.68)
      }
      join(0,1,frame.depth[i-side]||0)
      join(row,row+1,frame.depth[i+side]||0)
      join(0,row,i%side?frame.depth[i-1]:0)
      join(1,row+1,(i+1)%side?frame.depth[i+1]:0)
    }
    positions.needsUpdate=shades.needsUpdate=true
    water.setDrawRange(0,count);render()
  }
  let overhead=false
  const marker=new T.Mesh(new T.RingGeometry(2.7,3.8,24).rotateX(-Math.PI/2),new T.MeshBasicMaterial({color:'#ff631a',depthTest:false,transparent:true}))
  marker.visible=false;marker.renderOrder=5;scene.add(marker)
  let points:Point[]=[]
  function center(cell:number){
    const corner=cell+Math.floor(cell/side)
    // 두 삼각형이 만나는 대각선의 중점이 4m 격자의 중심이다.
    return new T.Vector3(pos.getX(corner)+spacing/2,(pos.getY(corner+1)+pos.getY(corner+row))/2,pos.getZ(corner)+spacing/2)
  }
  function updateView(){
    render()
    if(!points.length)return
    const w=canvas.clientWidth,h=canvas.clientHeight
    const anchors=points.flatMap(({id,cell})=>{
      const p=center(cell).project(camera)
      return p.z>=-1&&p.z<=1?[{id,x:(p.x+1)*w/2,y:(1-p.y)*h/2}]:[]
    })
    place(placeLabels(anchors,w,h))
  }
  function mark(cell:number,list:Point[]){
    points=list
    marker.visible=cell>=0&&!points.length
    if(marker.visible)marker.position.copy(center(cell))
    if(!points.length)place([])
    syncView(true)
  }
  let width=0,height=0
  function syncView(markersChanged=false){
    const w=Math.max(1,host.clientWidth),h=Math.max(1,host.clientHeight)
    const widthChanged=w!==width
    if(widthChanged||h!==height){
      width=w;height=h
      renderer.setSize(w,h)
      camera.aspect=w/h;camera.updateProjectionMatrix()
    }else if(!markersChanged)return
    // 높이만 변할 때는 시점을 유지한다. 뒤늦은 크기 알림은 같은 화면을 다시 그리지 않는다.
    if(widthChanged)reset(overhead)
    else updateView()
  }
  function reset(plan=false){
    overhead=plan
    const distance=(plan?505:674)/Math.min(1,camera.aspect)
    controls.target.set(0,top*.5-7,0)
    camera.position.set(plan?0:.46,plan?1:.85,plan?.001:.67).normalize().multiplyScalar(distance).add(controls.target)
    controls.update();updateView()
  }
  const down=new T.Vector2(),ray=new T.Raycaster()
  function start(e:PointerEvent){down.set(e.clientX,e.clientY)}
  function end(e:PointerEvent){
    if(Math.hypot(e.clientX-down.x,e.clientY-down.y)>4)return
    const r=canvas.getBoundingClientRect()
    ray.setFromCamera(new T.Vector2((e.clientX-r.left)*2/r.width-1,1-(e.clientY-r.top)*2/r.height),camera)
    const hit=ray.intersectObject(terrain)[0]
    if(hit){
      const idx=(x:number)=>Math.min(side-1,Math.max(0,Math.floor((x+half)/spacing)))
      pick(idx(hit.point.z)*side+idx(hit.point.x))
    }else pick(-1)
  }
  host.appendChild(canvas)
  controls.addEventListener('change',updateView)
  canvas.addEventListener('webglcontextrestored',updateView)
  canvas.addEventListener('pointerdown',start);canvas.addEventListener('pointerup',end)
  const observer=new ResizeObserver(()=>syncView())
  observer.observe(host);syncView()
  return {show,reset,mark,
    buildings(on:boolean){if(buildings)buildings.visible=on;render()},
    dispose(){
      observer.disconnect()
      canvas.removeEventListener('pointerdown',start);canvas.removeEventListener('pointerup',end)
      controls.removeEventListener('change',updateView)
      canvas.removeEventListener('webglcontextrestored',updateView)
      controls.dispose();sun.shadow.dispose();wall?.dispose()
      scene.traverse(o=>{if(o instanceof T.Mesh){o.geometry.dispose();o.material.dispose()}})
      renderer.dispose();renderer.forceContextLoss();canvas.remove()
    }
  }
}

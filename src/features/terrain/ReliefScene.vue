<script setup lang="ts">
import {onBeforeUnmount,onMounted,ref,watch} from 'vue'
import {Minus,Plus,RotateCcw,RotateCw,Navigation} from 'lucide-vue-next'
import * as T from 'three'
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js'
import type {XY} from '../../core/geo'
import type {Grid} from './contours'
import {step} from './terrain'

const props=defineProps<{grid:Grid,atlas:HTMLCanvasElement,revision:number,exaggeration:number,
  cursor:XY,points:XY[],height:number}>()
const emit=defineEmits<{pick:[point:XY],unavailable:[]}>()
const canvas=ref<HTMLCanvasElement>()
const heading=ref(0)
let dispose=()=>{}
let adjust=(turn:number,zoom:number)=>{}
let reset=()=>{}

onMounted(()=>{
  const view=canvas.value!
  const context=view.getContext('webgl2',{antialias:true,alpha:true})
  if(!context){emit('unavailable');return}
  const {width,radius,heights,indices,min,max}=props.grid
  const renderer=new T.WebGLRenderer({canvas:view,context,alpha:true,antialias:true})
  renderer.setPixelRatio(Math.min(2,window.devicePixelRatio))
  const scene=new T.Scene()
  const camera=new T.OrthographicCamera(-1,1,1,-1,.1,5000)
  const controls=new OrbitControls(camera,view)
  controls.enablePan=false
  controls.minZoom=.65;controls.maxZoom=6
  controls.minPolarAngle=.02;controls.maxPolarAngle=1.43

  // 표시 단위는 가로·세로 한 칸이다. 높이 배율은 장면에만 곱한다.
  const middle=(min+max)/2,positions=new Float32Array(heights.length*3),uv=new Float32Array(heights.length*2)
  for(let i=0;i<heights.length;i++){
    const x=i%width,y=Math.floor(i/width)
    positions[3*i]=x-radius;positions[3*i+1]=heights[i]?(heights[i]-middle)/step:0;positions[3*i+2]=y-radius
    uv[2*i]=x/(width-1);uv[2*i+1]=1-y/(width-1)
  }
  const mesh=new T.BufferGeometry()
  mesh.setAttribute('position',new T.BufferAttribute(positions,3))
  mesh.setAttribute('uv',new T.BufferAttribute(uv,2))
  mesh.setIndex(new T.BufferAttribute(indices,1))
  mesh.computeVertexNormals()
  const sheet=document.createElement('canvas')
  sheet.width=sheet.height=props.atlas.width
  const texture=new T.CanvasTexture(sheet)
  texture.colorSpace=T.SRGBColorSpace
  texture.anisotropy=Math.min(4,renderer.capabilities.getMaxAnisotropy())
  const ground=new T.Mesh(mesh,new T.MeshLambertMaterial({map:texture,side:T.DoubleSide}))
  // 외곽의 노출면은 모형의 두께만 표현한다. 결측 칸의 바닥이나 지층은 생성하지 않는다.
  const edges:number[]=[],colors:number[]=[]
  const rock=new T.Color('#a89b83'),base=new T.Color('#665e52')
  const floor=(min-middle)/step-radius*.045
  function side(i:number,j:number,inward:number){
    if(!heights[i]||!heights[j]||!heights[i+inward]||!heights[j+inward])return
    function vertex(k:number,bottom=false){
      const p=k*3,shade=bottom?base:rock
      edges.push(positions[p],bottom?floor:positions[p+1],positions[p+2])
      colors.push(shade.r,shade.g,shade.b)
    }
    vertex(i);vertex(j);vertex(i,true)
    vertex(i,true);vertex(j);vertex(j,true)
  }
  for(let i=0;i<width-1;i++){
    const last=heights.length-1
    side(i,i+1,width)
    side(last-i,last-i-1,-width)
    side(i*width,(i+1)*width,1)
    side(last-i*width,last-(i+1)*width,-1)
  }
  const rim=new T.BufferGeometry()
  rim.setAttribute('position',new T.Float32BufferAttribute(edges,3))
  rim.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  rim.computeVertexNormals()
  const border=new T.Mesh(rim,new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide}))
  ground.add(border)
  const sun=new T.DirectionalLight(0xfff4de,2.1)
  sun.position.set(-1,1.2,-1.3)
  const pin=new T.Mesh(new T.SphereGeometry(1,16,12),new T.MeshBasicMaterial({color:0xed4325}))
  scene.add(ground,pin,sun,new T.HemisphereLight(0xffffff,0x91a9c4,1.95))

  let frame=0
  function request(){
    if(!frame)frame=requestAnimationFrame(()=>{
      frame=0
      if(!view.isConnected)return
      pin.scale.setScalar((camera.right-camera.left)/camera.zoom*.009)
      heading.value=Math.round(controls.getAzimuthalAngle()*180/Math.PI)
      renderer.render(scene,camera)
      view.dataset.scene='ready'
    })
  }
  function fit(){
    const half=radius*1.32+(max-min)*props.exaggeration/(4*step)
    const w=view.clientWidth||1,h=view.clientHeight||1
    const x=half*Math.max(1,w/h),y=half*Math.max(1,h/w)
    camera.left=-x;camera.right=x;camera.top=y;camera.bottom=-y
    camera.updateProjectionMatrix()
    renderer.setSize(w,h,false)
    request()
  }
  function locate(){
    pin.visible=Number.isFinite(props.height)
    if(pin.visible)pin.position.set(props.cursor[0],(props.height-middle)/step*props.exaggeration,props.cursor[1])
    request()
  }
  function paint(){
    const ctx=sheet.getContext('2d')!
    ctx.clearRect(0,0,sheet.width,sheet.height)
    ctx.drawImage(props.atlas,0,0)
    ctx.beginPath()
    const scale=sheet.width/(2*radius)
    props.points.forEach(([x,y],i)=>{
      if(i)ctx.lineTo((x+radius)*scale,(y+radius)*scale)
      else ctx.moveTo((x+radius)*scale,(y+radius)*scale)
    })
    ctx.lineWidth=8;ctx.strokeStyle='#ffffff';ctx.stroke()
    ctx.lineWidth=4;ctx.strokeStyle='#0755bf';ctx.stroke()
    texture.needsUpdate=true
    request()
  }
  const stops=[
    watch(()=>props.exaggeration,value=>{ground.scale.y=value;locate();fit()},{immediate:true}),
    watch(()=>[props.cursor,props.height],locate,{immediate:true}),
    watch(()=>[props.revision,props.points],paint,{deep:true,immediate:true,flush:'post'})
  ]
  reset=()=>{
    camera.zoom=1
    camera.position.set(.48*radius,1.82*radius,2.1*radius)
    camera.updateProjectionMatrix()
    controls.update();request()
  }
  adjust=(turn,zoom)=>{
    camera.position.applyAxisAngle(new T.Vector3(0,1,0),turn*Math.PI/6)
    camera.zoom=T.MathUtils.clamp(camera.zoom*zoom,controls.minZoom,controls.maxZoom)
    camera.updateProjectionMatrix()
    controls.update();request()
  }
  // 회전·핀치가 끝나는 지점은 새 단면 꼭짓점으로 입력하지 않는다.
  let start:{id:number,x:number,y:number}|undefined
  function down(e:PointerEvent){
    start=e.button===0&&e.isPrimary?{id:e.pointerId,x:e.clientX,y:e.clientY}:undefined
  }
  function move(e:PointerEvent){
    if(start&&(e.pointerId!==start.id||Math.hypot(e.clientX-start.x,e.clientY-start.y)>5))start=undefined
  }
  function up(e:PointerEvent){
    move(e)
    if(!start)return
    start=undefined
    const b=view.getBoundingClientRect(),ray=new T.Raycaster()
    ray.setFromCamera(new T.Vector2((e.clientX-b.left)/b.width*2-1,1-(e.clientY-b.top)/b.height*2),camera)
    const hit=ray.intersectObject(ground,true)[0]
    if(hit?.object===ground)emit('pick',[Math.round(hit.point.x),Math.round(hit.point.z)])
  }
  view.addEventListener('pointerdown',down)
  view.addEventListener('pointermove',move)
  view.addEventListener('pointerup',up)
  controls.addEventListener('change',request)
  const resize=new ResizeObserver(fit)
  resize.observe(view)
  reset()
  dispose=()=>{
    for(const stop of stops)stop()
    resize.disconnect()
    controls.removeEventListener('change',request)
    controls.dispose()
    cancelAnimationFrame(frame)
    view.removeEventListener('pointerdown',down)
    view.removeEventListener('pointermove',move)
    view.removeEventListener('pointerup',up)
    rim.dispose();border.material.dispose()
    mesh.dispose();ground.material.dispose();texture.dispose()
    pin.geometry.dispose();pin.material.dispose()
    renderer.dispose()
    renderer.forceContextLoss()
  }
})
onBeforeUnmount(()=>dispose())
</script>
<template>
  <div class="volume">
    <canvas ref="canvas" aria-hidden="true" @webglcontextlost.prevent="emit('unavailable')"/>
    <div class="bearing" aria-hidden="true"><Navigation :style="{transform:'rotate('+(heading-45)+'deg)'}"/>북</div>
    <div class="orbit" role="group" aria-label="3D 시점" @keydown.stop>
      <button aria-label="왼쪽 회전" title="왼쪽 회전" @click="adjust(-1,1)"><RotateCcw/></button>
      <button aria-label="오른쪽 회전" title="오른쪽 회전" @click="adjust(1,1)"><RotateCw/></button>
      <button aria-label="지형 확대" @click="adjust(0,1.3)"><Plus/></button>
      <button aria-label="지형 축소" @click="adjust(0,1/1.3)"><Minus/></button>
      <button @click="reset">시점 초기화</button>
    </div>
  </div>
</template>
<style scoped src="../../design/components/terrain/ReliefScene.css"></style>

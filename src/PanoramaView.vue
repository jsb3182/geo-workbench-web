<script setup lang="ts">
import {onBeforeUnmount,onMounted,ref,useId,watch} from 'vue'
import {Minus,Plus,RotateCcw,X} from 'lucide-vue-next'
import * as T from 'three'
import {inspectPanorama} from './panoramaPhoto'

const props=defineProps<{file:File}>()
const emit=defineEmits<{close:[]}>()
const canvas=ref<HTMLCanvasElement>(),closeButton=ref<HTMLButtonElement>()
const help=useId(),ready=ref(false),error=ref(''),lost=ref(false)
const yaw=ref(0),pitch=ref(0),fov=ref(75)
const scene=new T.Scene(),camera=new T.PerspectiveCamera(75,1,.01,10)
const sphere=new T.SphereGeometry(1,96,64).scale(-1,1,1)
const surface=new T.MeshBasicMaterial({toneMapped:false})
scene.add(new T.Mesh(sphere,surface))
let renderer:T.WebGLRenderer|undefined,observer:ResizeObserver|undefined,bitmap:ImageBitmap|undefined
let frame=0,drag:{id:number,x:number,y:number}|undefined

function draw(){
  if(!ready.value||lost.value||frame)return
  frame=requestAnimationFrame(()=>{
    frame=0
    const el=canvas.value
    if(!el||!renderer||!ready.value||lost.value||!el.clientWidth||!el.clientHeight)return
    const w=el.clientWidth,h=el.clientHeight
    const ratio=Math.min(devicePixelRatio,2,Math.sqrt(4000000/(w*h)))
    const width=Math.floor(w*ratio),height=Math.floor(h*ratio)
    if(el.width!==width||el.height!==height)renderer.setSize(width,height,false)
    camera.aspect=w/h
    camera.fov=fov.value
    camera.updateProjectionMatrix()
    const rad=Math.PI/180
    camera.lookAt(-Math.cos(yaw.value*rad),Math.tan(pitch.value*rad),-Math.sin(yaw.value*rad))
    renderer.render(scene,camera)
  })
}
function reset(){
  yaw.value=pitch.value=0
  fov.value=75
  draw()
}
function zoom(step:number){
  fov.value=T.MathUtils.clamp(fov.value+step,35,95)
  draw()
}
function turn(x:number,y:number){
  yaw.value=T.MathUtils.euclideanModulo(yaw.value+x,360)
  pitch.value=T.MathUtils.clamp(pitch.value+y,-89,89)
  draw()
}
function begin(e:PointerEvent){
  if(!ready.value||!e.isPrimary||e.button!==0)return
  canvas.value!.focus({preventScroll:true})
  canvas.value!.setPointerCapture(e.pointerId)
  drag={id:e.pointerId,x:e.clientX,y:e.clientY}
}
function move(e:PointerEvent){
  if(!drag||drag.id!==e.pointerId)return
  const scale=fov.value/Math.max(1,canvas.value!.clientHeight)
  turn((drag.x-e.clientX)*scale,(e.clientY-drag.y)*scale)
  drag.x=e.clientX;drag.y=e.clientY
}
function key(e:KeyboardEvent){
  if(e.key==='Escape'){e.preventDefault();emit('close');return}
  if(e.key==='Tab'){
    // 뒤쪽 거리 화면의 조작 버튼으로 초점이 빠지지 않게 한다.
    const targets=(e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('canvas[tabindex="0"],button:not(:disabled)')
    const first=targets[0],last=targets[targets.length-1]
    if(e.target===(e.shiftKey?first:last)){
      e.preventDefault()
      ;(e.shiftKey?last:first).focus()
    }
    return
  }
  if(!ready.value||e.metaKey||e.ctrlKey||e.altKey)return
  switch(e.key){
    case 'ArrowLeft':turn(-10,0);break
    case 'ArrowRight':turn(10,0);break
    case 'ArrowUp':turn(0,10);break
    case 'ArrowDown':turn(0,-10);break
    case '+':case '=':zoom(-5);break
    case '-':zoom(5);break
    case 'Home':case '0':reset();break
    default:return
  }
  e.preventDefault()
}
function release(){
  ready.value=false
  drag=undefined
  cancelAnimationFrame(frame)
  frame=0
  surface.map?.dispose()
  surface.map=null
  bitmap?.close()
  bitmap=undefined
}
function restore(){
  lost.value=false
  if(surface.map)surface.map.needsUpdate=true
  draw()
}

onMounted(()=>{
  const el=canvas.value!
  observer=new ResizeObserver(draw)
  observer.observe(el)
  watch(()=>props.file,async(file,_,onCleanup)=>{
    let stale=false
    onCleanup(()=>{stale=true})
    release()
    error.value=''
    closeButton.value?.focus({preventScroll:true})
    let message='거리 사진 파일을 확인하세요.'
    try{
      const {image,width,height}=await inspectPanorama(file)
      if(stale)return
      message='사진을 표시하려면 브라우저의 WebGL 2 지원과 그래픽 가속을 확인하세요.'
      renderer??=new T.WebGLRenderer({canvas:el})
      const size=Math.min(width,4096,renderer.capabilities.maxTextureSize)
      message='사진을 읽을 수 없습니다. 다른 JPEG 또는 PNG 파일을 선택하세요.'
      const decoded=await createImageBitmap(image,{imageOrientation:'flipY',
        ...(size<width?{resizeWidth:size,resizeHeight:size/2,resizeQuality:'high'}:{})})
      if(stale){decoded.close();return}
      bitmap=decoded
      if(decoded.width!==size||decoded.height!==Math.min(height,size/2))throw Error()
      const texture=surface.map=new T.Texture(decoded)
      texture.colorSpace=T.SRGBColorSpace
      texture.flipY=false
      texture.wrapS=T.RepeatWrapping
      texture.generateMipmaps=false
      texture.minFilter=T.LinearFilter
      texture.needsUpdate=true
      surface.needsUpdate=true
      ready.value=true
      reset()
      el.focus({preventScroll:true})
    }catch(e){
      if(stale)return
      release()
      error.value=e instanceof Error&&/^(정상적인 JPEG|가로와 세로가|20MB 이내)/.test(e.message)?e.message:message
    }
  },{immediate:true})
})
onBeforeUnmount(()=>{
  observer?.disconnect()
  release()
  sphere.dispose()
  surface.dispose()
  renderer?.dispose()
  renderer?.forceContextLoss()
})
</script>

<template>
  <section class="panorama" aria-label="360도 거리 사진" @keydown.stop="key">
    <canvas ref="canvas" :tabindex="ready?0:-1" aria-label="360도 사진 탐색" :aria-describedby="help"
      @pointerdown="begin" @pointermove="move" @lostpointercapture="drag=undefined"
      @wheel.prevent="zoom(Math.sign($event.deltaY)*5)" @webglcontextlost.prevent="lost=true" @webglcontextrestored="restore"></canvas>
    <div class="bar">
      <strong>360° 거리 사진</strong>
      <button ref="closeButton" aria-label="거리 사진 닫기" @click="emit('close')"><X/>닫기</button>
    </div>
    <p v-if="error" role="alert">{{error}}</p>
    <p v-else-if="lost||!ready" role="status">{{lost?'그래픽 연결 복구를 기다리고 있습니다.':'사진을 불러오는 중입니다.'}}</p>
    <div v-else class="control">
      <div role="group" aria-label="사진 시야 조절">
        <button aria-label="거리 사진 축소" title="축소" :disabled="fov>=95" @click="zoom(5)"><Minus/></button>
        <span>시야각 {{fov}}°</span>
        <button aria-label="거리 사진 확대" title="확대" :disabled="fov<=35" @click="zoom(-5)"><Plus/></button>
        <button aria-label="거리 사진 초기화" title="초기화" @click="reset"><RotateCcw/>초기화</button>
      </div>
      <small :id="help">드래그 또는 방향키로 회전 · 휠로 확대 및 축소</small>
    </div>
  </section>
</template>

<style scoped>
.panorama{position:absolute;inset:0;z-index:6;overflow:hidden;background:var(--scene-menu);color:var(--scene-white)}
canvas{display:block;width:100%;height:100%;touch-action:none;cursor:grab}
canvas:active{cursor:grabbing}
canvas:focus-visible{outline:3px solid var(--scene-focus);outline-offset:-3px}
.bar,.control,p{position:absolute;left:50%;transform:translateX(-50%)}
.bar,.control div{display:flex;align-items:center;gap:4px}
.bar{top:max(12px,env(safe-area-inset-top));width:calc(100% - 32px);justify-content:space-between;pointer-events:none}
.bar strong,.control small,p{border-radius:4px;background:var(--scene-panel);padding:8px 12px}
button{padding:8px;min-height:44px;min-width:44px;pointer-events:auto}
.control{bottom:max(16px,env(safe-area-inset-bottom));width:max-content;max-width:calc(100% - 16px);text-align:center}
.control div{border:1px solid var(--edge);background:var(--paper);color:var(--ink);padding:4px;border-radius:8px;justify-content:center}
.control button{border:0}
.control small{display:block;font-size:13px;margin-top:8px}
.control span{min-width:76px;font-variant-numeric:tabular-nums}
p{top:50%;transform:translate(-50%,-50%);width:max-content;max-width:calc(100% - 32px);margin:0;line-height:1.5}
@media(max-width:480px){.bar{width:calc(100% - 16px)}.control small{font-size:12px;padding:4px 8px}}
@media(max-height:420px){.control{bottom:8px}.control small{display:none}.bar{top:8px}}
</style>

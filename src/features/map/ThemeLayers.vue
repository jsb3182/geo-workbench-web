<script setup lang="ts">
import {computed,onBeforeUnmount,onMounted,ref,shallowRef,watch} from 'vue'
import type {Map as MapView} from 'maplibre-gl'
import type {ThemeCommand} from '../chat/themeCommand'
import {MapPinned,X,ZoomIn} from 'lucide-vue-next'
import {themes,themeStack,themeFrame,themeImage,type Theme} from './themes'

const props=defineProps<{view:MapView,token:string,active:boolean}>()
const trigger=ref<HTMLButtonElement>()
const open=ref(false),opacity=ref(90),selected=ref<string[]>([])
const individual=ref<Record<string,number>>({})
watch(opacity,()=>{individual.value={}})
const frame=shallowRef<ReturnType<typeof themeFrame>>()
const zoom=ref(props.view.getZoom()),tilted=ref(false)
const failed=ref<string[]>([]),loaded=ref<string[]>([])
const enabled=computed(()=>themeStack.filter(t=>selected.value.includes(t.data)))
const tooSmall=(t:Theme)=>zoom.value+1e-6<t.min
const visible=computed(()=>enabled.value.filter(t=>!tooSmall(t)))
const needsZoom=computed(()=>enabled.value.some(tooSmall))
const hint=computed(()=>failed.value.length?'수신 실패':tilted.value?'기울기 해제':needsZoom.value?'확대 필요':'')
let timer:number|undefined
function clear(){
  window.clearTimeout(timer)
  frame.value=undefined
  loaded.value=[]
  failed.value=[]
}
function refresh(){
  clear()
  if(!props.active||props.view.isMoving())return
  if(!selected.value.length)return
  tilted.value=props.view.getPitch()!==0
  if(tilted.value)return
  const next=themeFrame(props.view)
  if(!next)return
  // 큰 화면에서 이미지 크기를 제한한 경우 실제 요청 해상도로 확대 여부를 결정한다.
  zoom.value=props.view.getZoom()+Math.log2(next.scale)
  if(visible.value.length)timer=window.setTimeout(()=>{frame.value=next},260)
}
function toggle(t:Theme){
  const i=selected.value.indexOf(t.data)
  if(i<0)selected.value.push(t.data)
  else{
    selected.value.splice(i,1)
    failed.value=failed.value.filter(v=>v!==t.data)
    loaded.value=loaded.value.filter(v=>v!==t.data)
  }
  if(!visible.value.length||!frame.value)refresh()
}
function close(){
  open.value=false
  trigger.value?.focus()
}
function expand(t:Theme){
  close()
  props.view.easeTo({zoom:props.view.getZoom()+Math.max(0,t.min-zoom.value),pitch:0,duration:240})
}
function finish(e:Event,t:Theme,ok:boolean){
  if(!(e.target as HTMLImageElement).isConnected||!selected.value.includes(t.data))return
  if(ok)loaded.value.push(t.data)
  else failed.value.push(t.data)
}
function reset(){
  selected.value=[]
  individual.value={}
  clear()
}
function applyTheme(cmd:ThemeCommand):string{
  if(cmd.action==='open'){
    open.value=true
    return '지도 왼쪽에 지적도·주제도 목록을 열었습니다. 항목별로 표시를 바꾸거나 불투명도를 조절하세요.'
  }
  if(cmd.action==='clear'){
    reset()
    return '지적도·주제도를 모두 껐습니다.'
  }
  const t=themes.find(row=>row.data===cmd.theme?.data)
  if(!t||!['on','off'].includes(cmd.action))throw Error('지적도·주제도에서 항목과 표시 방법을 확인하세요.')
  const on=cmd.action==='on'
  if(cmd.opacity!==undefined){
    if(!on||!Number.isInteger(cmd.opacity)||cmd.opacity<10||cmd.opacity>100||cmd.opacity%5)throw Error('불투명도를 확인하세요.')
    individual.value[t.data]=cmd.opacity
  }
  const changed=selected.value.includes(t.data)!==on
  if(changed)toggle(t)
  const prefix=t.name+' · '+(cmd.opacity===undefined?'':'불투명도 '+cmd.opacity+'% · ')
  if(!on)return prefix+(changed?'표시를 껐습니다.':'이미 꺼져 있습니다.')
  const status=prefix+(changed?'표시를 켰습니다.':'이미 켜져 있습니다.')
  if(tilted.value)return status+' 지적도·주제도에서 기울기 해제를 누르세요.'
  if(tooSmall(t))return status+' 확대가 필요합니다. 지적도·주제도에서 '+t.name+' 옆의 확대를 누르세요.'
  if(failed.value.includes(t.data))return status+' 수신에 실패했습니다. 지적도·주제도에서 다시 시도를 누르세요.'
  return status+' 현재 범위에 해당 경계가 없는 곳은 투명하게 보입니다.'
}
defineExpose({applyTheme})
watch(()=>props.token,reset)
watch(()=>props.active,v=>{if(!v)open.value=false;refresh()})
onMounted(()=>{
  props.view.on('movestart',clear)
  props.view.on('moveend',refresh)
  props.view.on('resize',refresh)
  refresh()
})
onBeforeUnmount(()=>{
  props.view.off('movestart',clear)
  props.view.off('moveend',refresh)
  props.view.off('resize',refresh)
  clear()
})
</script>

<template>
  <Teleport :to="view.getCanvasContainer()">
    <div v-if="active&&frame" class="theme-overlay" aria-hidden="true">
      <template v-for="t in visible" :key="t.data">
        <img v-if="!failed.includes(t.data)" referrerpolicy="origin" draggable="false" alt=""
          :width="frame.width" :height="frame.height" :src="themeImage(token,t,frame)"
          :style="{transform:frame.transform,opacity:(individual[t.data]??opacity)/100,visibility:loaded.includes(t.data)?'visible':'hidden'}"
          @load="finish($event,t,true)" @error="finish($event,t,false)">
      </template>
    </div>
  </Teleport>
  <div v-if="active" class="themes" @keydown.esc.stop="close">
    <button ref="trigger" class="theme-switch" aria-label="지적도·주제도" :aria-expanded="open"
      :class="{chosen:selected.length}" @click="open=!open">
      <MapPinned/>지적도·주제도<b v-if="selected.length">{{selected.length}}</b>
      <small v-if="!open&&selected.length&&hint">{{hint}}</small>
    </button>
    <section v-if="open" class="theme-panel" aria-label="지적도·주제도 설정">
      <div class="theme-head">
        <strong>지도 레이어</strong>
        <button :disabled="!selected.length" @click="reset">모두 끄기</button>
        <button aria-label="주제도 설정 닫기" @click="close"><X/></button>
      </div>
      <div class="theme-scroll">
        <label class="opacity">불투명도<input v-model.number="opacity" aria-label="주제도 불투명도" type="range" min="10" max="100" step="5"><span>{{opacity}}%</span></label>
        <div v-if="tilted||failed.length" class="theme-issue" role="status">
          <template v-if="tilted">평면에서 볼 수 있습니다.<button @click="view.jumpTo({pitch:0})">기울기 해제</button></template>
          <template v-else>일부 레이어 수신 실패<button @click="failed=[]">다시 시도</button></template>
        </div>
        <div v-for="(t,i) in themes" :key="t.data" class="theme-row" :class="{group:i===2||i===8}">
          <label><input type="checkbox" :checked="selected.includes(t.data)" @change="toggle(t)">{{t.name}}</label>
          <template v-if="selected.includes(t.data)">
            <button v-if="tooSmall(t)" :aria-label="t.name+' 확대'" @click="expand(t)"><ZoomIn/>확대</button>
            <small v-else-if="failed.includes(t.data)">수신 실패</small>
            <small v-else-if="!tilted&&!loaded.includes(t.data)">불러오는 중</small>
            <label class="opacity local-opacity">농도<input type="range" min="10" max="100" step="5" :aria-label="t.name+' 불투명도'"
              :value="individual[t.data]??opacity" @input="individual[t.data]=($event.target as HTMLInputElement).valueAsNumber">
              <span>{{individual[t.data]??opacity}}%</span></label>
          </template>
        </div>
        <p>브이월드에 화면 범위를 보냅니다. 해당 경계가 없는 곳은 투명하게 보입니다. 전체 불투명도를 바꾸면 개별 값도 맞춰집니다.</p>
        <p>국토교통부 공간정보 오픈플랫폼 브이월드 WMS · <a href="https://www.data.go.kr/data/15058805/openapi.do" target="_blank" rel="noopener noreferrer">출처와 이용 조건</a></p>
      </div>
    </section>
  </div>
</template>

<style scoped src="../../design/components/map/ThemeLayers.css"></style>

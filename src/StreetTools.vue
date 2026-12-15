<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import {ExternalLink,ImagePlus,Pause,Play,Redo2,Undo2,X} from 'lucide-vue-next'
import type {XY} from './geo'
import {routePose,type RouteAction,type RouteState} from './schoolPath'
import {roadviewUrl,streetPoint,zoneNames} from './streetSources'
import {dataLookup} from './vworld'

const props=defineProps<{mode:'route'|'photo',path:RouteState,center:XY,building?:XY,token:string,real:boolean,cached?:boolean}>()
const emit=defineEmits<{close:[],action:[name:RouteAction],seek:[n:number],photo:[file:File]}>()
const photos=ref(props.mode==='photo')
const input=ref<HTMLInputElement>()
const location=ref(props.mode==='route'?'current':props.building?'building':'center')
watch(()=>props.building,b=>{if(!b&&location.value==='building')location.value='center'})
const zone=ref(''),loading=ref(false)
const points=computed(()=>props.path.points)
const meters=(n:number)=>n.toLocaleString('ko-KR',{minimumFractionDigits:1,maximumFractionDigits:1})+' m'
const instruction=computed(()=>props.path.message||(props.path.editing?
  (!points.value.length?'지면을 눌러 출발점을 찍으세요.':'경유지와 도착점을 차례로 찍으세요.'):'슬라이더로 위치를 바꾸거나 걸어 보세요.'))

function toPhotos(){
  if(props.path.walking)emit('action','pause')
  photos.value=true
}
function openPhoto(){
  const file=input.value?.files?.[0]
  if(!file)return
  input.value!.value=''
  emit('photo',file)
}
function openRoadview(){
  if(!props.real)return
  let point=props.center
  if(location.value==='building'&&props.building)point=props.building
  if(props.path.length){
    if(location.value==='start')point=streetPoint(props.center,points.value[0])
    if(location.value==='end')point=streetPoint(props.center,points.value.at(-1)!)
    if(location.value==='current'){
      const p=routePose(points.value,props.path.distance)
      point=streetPoint(props.center,[p.x,p.z])
    }
  }
  window.open(roadviewUrl(point),'_blank','noopener,noreferrer')
}
async function district(){
  if(!props.real||loading.value)return
  if(zone.value){zone.value='';return}
  loading.value=true
  try{
    const p=props.center.map(n=>n.toFixed(7)).join(' ')
    const rows=await dataLookup(props.token,'LT_C_DESCH',{geomFilter:'POINT('+p+')'},10)
    zone.value=zoneNames(rows).join(' / ')||'이 중심점에서 확인된 학구가 없습니다.'
  }catch{zone.value='학구 정보를 받을 수 없습니다. 브이월드에서 확인하세요.'}
  finally{loading.value=false}
}
</script>
<template>
  <section class="tools" :aria-label="photos?'거리뷰':'통학로 거리'">
    <template v-if="photos">
      <div class="line">
        <strong>거리뷰</strong>
        <button aria-label="거리뷰 닫기" @click="mode==='photo'?emit('close'):photos=false"><X/></button>
      </div>
      <template v-if="real">
        <div class="line">
          <select v-model="location" aria-label="로드뷰 위치">
            <option value="center">구역 중심</option>
            <option v-if="building" value="building">선택 건물</option>
            <template v-if="path.length">
              <option value="start">출발점</option><option value="current">보행 위치</option><option value="end">도착점</option>
            </template>
          </select>
          <button class="primary" @click="openRoadview">카카오 로드뷰 열기<ExternalLink/></button>
        </div>
        <p>열 때 선택한 한 지점의 좌표만 카카오에 보냅니다. 새 창에 표시되며 촬영 지점이 없을 수 있습니다.</p>
      </template>
      <p v-else-if="cached">캐시에서 연 구역은 좌표를 외부로 보내지 않습니다. 내 360도 사진을 열 수 있습니다.</p>
      <p v-else>가상 거리에는 촬영 위치가 없습니다. 실제 구역을 불러오면 카카오 로드뷰와 연결됩니다.</p>
      <input hidden ref="input" type="file" accept="image/jpeg,image/png" aria-label="360도 거리 사진 파일" @change="openPhoto">
      <button @click="input?.click()"><ImagePlus/>내 360도 사진 열기</button>
      <p>가로세로 비율이 2:1인 사진(.jpg, .jpeg, .png)을 20MB까지 지원합니다. 사진은 이 기기에서만 열립니다.</p>
    </template>
    <template v-else>
      <div class="line">
        <strong>통학로 거리</strong><span>{{points.length}}점</span><b>{{meters(path.length)}}</b>
        <button aria-label="통학로 닫기" @click="emit('close')"><X/></button>
      </div>
      <p class="instruction" role="status">{{instruction}}</p>
      <div v-if="path.editing" class="line path-buttons">
        <button :disabled="!points.length" aria-label="마지막 점 취소" title="마지막 점 취소" @click="emit('action','undo')"><Undo2/>취소</button>
        <button :disabled="!points.length" @click="emit('action','clear')">경로 지우기</button>
        <button class="primary" :disabled="!path.length" @click="emit('action','finish')">그리기 완료</button>
      </div>
      <template v-else>
        <div class="line">
          <span>{{meters(path.distance)}}</span>
          <input aria-label="통학로 이동 거리" :aria-valuetext="meters(path.distance)" type="range" min="0" :max="path.length" step="any" :value="path.distance"
            @input="emit('seek',($event.target as HTMLInputElement).valueAsNumber)">
          <span>{{meters(path.length)}}</span>
        </div>
        <div class="line path-buttons">
          <button @click="emit('action','edit')"><Redo2/>편집</button>
          <button @click="toPhotos">거리뷰</button>
          <button v-if="path.walking" class="primary" @click="emit('action','pause')"><Pause/>걷기 멈춤</button>
          <button v-else class="primary" @click="emit('action','walk')"><Play/>통학로 걷기</button>
        </div>
      </template>
      <div class="zone" v-if="real">
        <button :disabled="loading" @click="district">{{loading?'조회 중':zone?'학구 닫기':'초등 통학구역'}}</button>
        <span>{{zone||'누르면 구역 중심만 브이월드로 전송'}}</span>
      </div>
      <p>직접 그린 수평 거리입니다. 보도와 통행 가능 여부는 확인되지 않았습니다.</p>
    </template>
  </section>
</template>

<style scoped>
.tools{position:absolute;left:50%;bottom:max(16px,env(safe-area-inset-bottom));transform:translateX(-50%);width:min(496px,calc(100% - 16px));max-height:55%;overflow:auto;background:var(--paper);color:var(--ink);border:1px solid var(--edge);border-radius:8px;padding:12px 16px;box-shadow:0 4px 16px var(--scene-shadow);display:grid;gap:8px}
.line,.zone{display:flex;gap:8px;align-items:center}
strong{font-size:16px;flex:1}
b{font:600 16px var(--number);color:var(--action)}
button,select{margin:0;padding:8px;gap:4px;font-size:14px}
.path-buttons button{flex:1}
.line span{white-space:nowrap;font-size:13px;font-variant-numeric:tabular-nums}
input[type=range]{margin:0;accent-color:var(--action);min-height:24px}
p,.zone{font-size:13px;color:var(--secondary);line-height:1.5;margin:0;overflow-wrap:anywhere}
.instruction{color:var(--ink);font-size:14px}
.zone button{color:var(--action);font-size:13px}
@media(max-width:550px),(max-height:620px){
  .tools{padding:8px;gap:4px;bottom:8px}
  button,select,.instruction{font-size:13px;padding:4px;min-height:32px}
  .instruction{min-height:0;padding:0}
  .line{gap:4px}
  p,.zone,.zone button{font-size:12px}
}
</style>

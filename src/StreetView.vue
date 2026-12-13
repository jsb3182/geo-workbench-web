<script setup lang="ts">
import {onBeforeUnmount,onMounted,ref,shallowRef} from 'vue'
import {ArrowLeft,Building2,Footprints,Landmark,MapPinned,Moon,Pause,Play,Sun,X} from 'lucide-vue-next'
import type {XY} from './geo'
import {dataLookup} from './vworld'
import {streetBox,toBuildings,type Building} from './streetData'
import {streetScene,type View} from './streetScene'

const props=defineProps<{center:XY,token:string,real:boolean}>()
const emit=defineEmits<{close:[]}>()
const dialog=ref<HTMLDialogElement>(),host=ref<HTMLElement>()
const views=[['도시 전경',Landmark],['거리 상세',Building2],['보행 시점',Footprints]] as const
const active=ref<View>('거리 상세'),night=ref(false),available=ref(false),walking=ref(false)
const playing=ref(!matchMedia('(prefers-reduced-motion: reduce)').matches)
const selected=shallowRef<Building>(),source=ref(''),busy=ref(false),warning=ref('')
let model:ReturnType<typeof streetScene>|undefined,closed=false
function view(next:View){
  selected.value=undefined
  active.value=next;model?.view(next)
}
function open(rows:Building[]|null){
  warning.value=''
  try{
    model=streetScene(host.value!,rows,b=>selected.value=b)
    source.value=rows?'브이월드 건물 '+rows.length+'개 중 '+rows.filter(b=>b.floors).length+'개 층수 확인':''
    walking.value=model.canWalk;available.value=true
    model.play(playing.value)
  }catch{warning.value='3D 거리를 그릴 수 없습니다. 브라우저의 WebGL 2 지원과 그래픽 가속 설정을 확인하세요.'}
}
async function load(){
  busy.value=true;warning.value=''
  try{
    const rows=await dataLookup(props.token,'LT_C_SPBD',{geomFilter:streetBox(props.center)},500)
    if(!closed)open(toBuildings(rows,props.center))
  }catch(e){
    warning.value=e instanceof Error&&/^(주변에|도형의|국내 지도|브이월드)/.test(e.message)?e.message:'건물 정보를 읽지 못했습니다. 다른 지점을 선택하세요.'
  }finally{busy.value=false}
}
onMounted(()=>{
  dialog.value!.showModal()
  if(!props.real)open(null)
})
onBeforeUnmount(()=>{closed=true;model?.dispose();dialog.value?.close()})
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" class="street-dialog" aria-label="3D 거리 상세" @cancel.prevent="emit('close')">
      <div ref="host" class="viewport"></div>
      <div class="street-head">
        <button class="panel" @click="emit('close')"><ArrowLeft/>지도 복귀</button>
        <div v-if="available" class="panel source">
          <strong>{{source||'수림동 가상 거리'}}</strong>
          <span v-if="source">층당 3.2m로 추정한 높이와 예시 외벽</span>
          <span>{{walking?'가상 보행':'보행 공간 부족'}}</span>
        </div>
      </div>
      <div v-if="!available" class="panel prompt">
        <h2><MapPinned/>지도 중심의 건물 보기</h2>
        <p v-if="real">브이월드에 약 320m × 320m 범위를 보내 건물 외곽과 지상 층수를 최대 500건까지 조회합니다. 조회한 자료는 이 창에서만 사용합니다.</p>
        <p v-if="real">층수가 없으면 바닥 윤곽만 표시합니다. 창문과 외벽, 보행자는 가상 표현입니다. 보행 경로는 실제 보도와 다릅니다.</p>
        <p v-if="warning" role="alert">{{warning}}</p>
        <div v-if="real" class="choices">
          <button class="primary" :disabled="busy" @click="load">{{busy?'조회 중…':'브이월드 건물 불러오기'}}</button>
          <button :disabled="busy" @click="open(null)">가상 거리 보기</button>
        </div>
      </div>
      <template v-else>
        <div v-if="selected" class="panel info" role="status">
          <div>
            <strong>{{selected.name||'이름 미등록 건물'}}</strong>
            <span v-if="selected.floors">지상 {{selected.floors}}층 ({{source?'높이 추정':'예제 높이'}} {{selected.height?.toFixed(1)}}m)</span>
            <span v-else>층수가 없어 바닥 윤곽만 표시합니다.</span>
          </div>
          <button aria-label="건물 정보 닫기" @click="selected=undefined"><X/></button>
        </div>
        <div class="dock">
          <div class="panel actions">
            <div class="view-modes">
              <button v-for="[name,icon] in views" :key="name" :aria-pressed="active===name" :disabled="name==='보행 시점'&&!walking" @click="view(name)">
                <component :is="icon"/>{{name}}
              </button>
            </div>
            <div class="time-modes">
              <button @click="night=!night;model?.night(night)"><Sun v-if="night"/><Moon v-else/>{{night?'낮':'저녁'}}</button>
              <button v-if="walking" @click="playing=!playing;model?.play(playing)"><Pause v-if="playing"/><Play v-else/>{{playing?'동작 멈춤':'동작 재생'}}</button>
            </div>
          </div>
          <span class="tip">{{active==='보행 시점'?'보행 눈높이 1.65m':'드래그로 회전하고 휠로 확대'}}<span>건물을 눌러 층수 확인</span></span>
        </div>
      </template>
    </dialog>
  </Teleport>
</template>

<style scoped>
.street-dialog{position:fixed;inset:0;max-width:none;max-height:none;width:100%;height:100%;padding:0;margin:0;border:0;border-radius:0;overflow:hidden;background:var(--scene-menu);color:var(--scene-white);font:14px var(--body)}
.viewport{position:absolute;inset:0;cursor:grab}
.viewport:active{cursor:grabbing}
.panel{color:var(--ink);box-shadow:0 4px 16px var(--scene-shadow);border:1px solid var(--edge);background:var(--paper);border-radius:8px}
.street-head,.info,.choices,.actions,.view-modes,.time-modes,h2{display:flex;align-items:center;gap:8px}
.street-head{position:absolute;top:16px;left:16px;right:16px;justify-content:space-between;align-items:flex-start;pointer-events:none}
.street-head button{pointer-events:auto}
.source{padding:8px 12px;text-align:right}
.panel span{display:block;color:var(--secondary);font-size:13px;margin-top:4px}
.prompt{width:min(420px,calc(100% - 32px));padding:24px;max-height:calc(100% - 104px);overflow:auto}
h2{font-size:18px;margin:0}
.prompt p{line-height:1.65;margin:16px 0}
.choices{flex-wrap:wrap}
.prompt,.dock{position:absolute;left:50%;transform:translateX(-50%)}
.prompt{top:50%;transform:translate(-50%,-50%)}
.dock{bottom:max(20px,env(safe-area-inset-bottom));text-align:center}
.actions{padding:8px;justify-content:center}
.view-modes,.time-modes{gap:4px}
.time-modes{padding-left:8px;border-left:1px solid var(--edge)}
button{font-size:14px;padding:8px 12px}
.actions button,.info button{border:0}
.actions button[aria-pressed=true]{background:var(--action);color:var(--paper)}
.tip{display:inline-block;background:var(--scene-panel);color:var(--scene-white);padding:4px 12px;border-radius:4px;font-size:13px;margin-top:8px}
.tip span{margin-left:12px;border-left:1px solid var(--scene-edge);padding-left:12px}
.info{position:absolute;top:112px;right:16px;max-width:calc(100% - 32px);overflow-wrap:anywhere;padding:12px}
@media(max-width:650px){
  .street-head{top:8px;left:8px;right:8px}
  .info{right:8px;top:100px}
  .dock{width:calc(100% - 16px);max-width:354px;bottom:max(12px,env(safe-area-inset-bottom))}
  .actions{flex-direction:column;gap:4px}
  .time-modes{border:0;padding:0}
  button,.tip,.source,.panel span{font-size:12px}
  button{padding:8px;gap:4px;min-height:38px}
  .tip{padding:4px}.tip span{margin-left:4px;padding-left:4px}
}
@media(max-height:440px){.tip{display:none}.dock{bottom:4px}.street-head{top:4px}}
</style>

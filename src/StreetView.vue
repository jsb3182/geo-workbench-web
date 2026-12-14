<script setup lang="ts">
import {computed,onBeforeUnmount,onMounted,ref,shallowRef} from 'vue'
import {ArrowLeft,Building2,Footprints,Landmark,MapPinned,Moon,Pause,Play,Sun,X} from 'lucide-vue-next'
import {seoul,type XY} from './geo'
import {streets} from './sceneTime'
import {addressLookup,dataLookup,placeLookup} from './vworld'
import {streetBox,toBuildings,type Building} from './streetData'
import {streetScene,type View} from './streetScene'
import {basin,terrainPoints,type District,type Terrain} from './floodModel'
import FloodView from './FloodView.vue'

const props=defineProps<{center:XY,token:string,real:boolean,flood:boolean,terrainReady:boolean,terrain:(points:XY[])=>Promise<Terrain>}>()
const district=shallowRef<District>()
const emit=defineEmits<{close:[],target:[point:XY]}>()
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
type Target={label:string,point:XY,detail?:string}
const searching=ref(false),region=ref<keyof typeof streets|''>('')
const kind=ref('place'),query=ref(''),results=shallowRef<Target[]>([]),chosen=shallowRef<Target>()
const current=shallowRef<Target>({label:Math.hypot(props.center[0]-seoul[0],props.center[1]-seoul[1])<.0001?'서울 시청':'선택 지점',point:props.center})
const target=computed<Target|undefined>(()=>searching.value?chosen.value:region.value?{point:streets[region.value],label:region.value}:current.value)
function resetSearch(){
  chosen.value=undefined;results.value=[];warning.value=''
}
function switchMode(search:boolean){
  searching.value=search;resetSearch()
}
async function find(){
  const text=query.value.trim()
  if(!text||busy.value)return
  resetSearch();busy.value=true
  try{
    if(kind.value==='place'){
      const rows=await placeLookup(props.token,text)
      if(!closed)results.value=rows.map(r=>({label:String(r.address),point:[r.lon,r.lat],detail:r.road||r.parcel}))
    }else{
      const row=await addressLookup(props.token,kind.value,text)
      if(!closed)chosen.value={label:row.address,point:[row.lon,row.lat]}
    }
  }catch(e){
    warning.value=e instanceof Error&&/^(주소를|장소를|브이월드)/.test(e.message)?e.message:'위치를 찾지 못했습니다. 지역명과 검색어를 확인하세요.'
  }finally{busy.value=false}
}
function chooseAgain(){
  district.value=undefined
  model?.dispose();model=undefined
  available.value=night.value=false
  active.value='거리 상세'
  selected.value=undefined;source.value=''
  region.value='';query.value=''
  switchMode(false)
}
async function load(simulation=false){
  const place=target.value
  if(!place||busy.value)return
  busy.value=true;warning.value=''
  try{
    if(simulation){
      const points=terrainPoints(place.point)
      const xs=points.map(p=>p[0]),ys=points.map(p=>p[1])
      const geomFilter='BOX('+[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)].map(v=>v.toFixed(7)).join(',')+')'
      const [rows,terrain]=await Promise.all([
        dataLookup(props.token,'LT_C_SPBD',{geomFilter},1000),props.terrain(points)
      ])
      if(closed)return
      if(rows.length>=1000)throw Error('건물 수가 조회 한도에 도달했습니다. 위치를 조금 옮겨 주세요.')
      const buildings=rows.length?toBuildings(rows,place.point):[]
      const field=basin(terrain.heights,buildings)
      current.value=place
      district.value={...terrain,buildings,field}
      emit('target',place.point)
      return
    }
    const rows=await dataLookup(props.token,'LT_C_SPBD',{geomFilter:streetBox(place.point)},500)
    if(closed)return
    open(toBuildings(rows,place.point))
    if(available.value){
      current.value=place
      emit('target',place.point)
    }
  }catch(e){
    warning.value=e instanceof Error&&/^(주변에|도형의|국내 지도|브이월드|건물 수가|지형 높이)/.test(e.message)?e.message:'건물 정보를 읽지 못했습니다. 다른 지점을 선택하세요.'
  }finally{busy.value=false}
}
onMounted(()=>{
  dialog.value!.showModal()
  if(!props.real){
    if(props.flood)warning.value='지형 침수 실험은 브이월드 지도가 필요합니다. 지도에 연결한 뒤 3D의 침수 메뉴를 여세요.'
    else open(null)
  }
})
onBeforeUnmount(()=>{closed=true;model?.dispose();dialog.value?.close()})
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" class="street-dialog" aria-label="3D 거리 상세" @cancel.prevent="emit('close')">
      <FloodView v-if="district" :district="district" :label="current.label" @choose="chooseAgain" @close="emit('close')"/>
      <template v-else>
      <div ref="host" class="viewport"></div>
      <div class="street-head">
        <div class="back">
          <button class="panel" @click="emit('close')"><ArrowLeft/>지도 복귀</button>
          <button v-if="real&&available" class="panel" @click="chooseAgain"><MapPinned/>다른 지역</button>
        </div>
        <div v-if="available" class="panel source">
          <strong>{{source?current.label:'수림동 가상 거리'}}</strong>
          <span v-if="source">{{source}}</span>
          <span v-if="source">층당 3.2m로 추정한 높이와 예시 외벽</span>
          <span>{{walking?'가상 보행':'보행 공간 부족'}}</span>
        </div>
      </div>
      <div v-if="!available" class="panel prompt">
        <h2><MapPinned/>{{flood?'전국 3D 침수 시뮬레이션':'전국 3D 거리 찾기'}}</h2>
        <template v-if="real">
          <div class="pick-mode">
            <button :aria-pressed="!searching" :disabled="busy" @click="switchMode(false)">지역 선택</button>
            <button :aria-pressed="searching" :disabled="busy" @click="switchMode(true)">주소·장소 검색</button>
          </div>
          <label v-if="!searching">지역 바로가기
            <select v-model="region" :disabled="busy" @change="resetSearch">
              <option value="">{{current.label}} (지도 중심)</option>
              <option v-for="(_,name) in streets" :key="name" :value="name">{{name}}</option>
            </select>
          </label>
          <form v-else @submit.prevent="find" autocomplete="off">
            <div class="find">
              <select v-model="kind" aria-label="검색 유형" :disabled="busy" @change="resetSearch">
                <option value="place">장소명</option>
                <option value="ROAD">도로명</option>
                <option value="PARCEL">지번</option>
              </select>
              <input v-model="query" aria-label="검색어" :disabled="busy" maxlength="120" :placeholder="kind==='place'?'예) 여수역':kind==='ROAD'?'시·군·구와 도로명, 건물번호':'시·군·구와 동·리, 지번'" @input="resetSearch">
              <button :disabled="busy||!query.trim()">검색</button>
            </div>
            <div v-if="results.length" class="matches">
              <button type="button" v-for="(item,i) in results" :key="i" :disabled="busy" :aria-pressed="chosen===item" @click="chosen=item;warning=''">
                {{item.label}}<span v-if="item.detail">{{item.detail}}</span>
              </button>
            </div>
            <p v-if="chosen" role="status">선택한 위치 <strong>{{chosen.label}}</strong></p>
          </form>
          <p class="caption">{{searching?'검색어는 검색할 때 브이월드로 보냅니다. ':''}}선택한 곳 주변 약 320m × 320m 범위를 브이월드에 보내 건물을 조회합니다. 침수 실험은 지형 높이도 함께 읽습니다.</p>
          <p v-if="flood" class="caption">가상 강우와 배수 조건으로 빗물이 모이는 곳을 살펴봅니다. 실제 재난 예보나 대피 판단에 사용할 수 없습니다.</p>
          <p v-else class="caption">층수가 없으면 바닥 윤곽만 표시합니다. 외벽과 보행자는 가상 표현입니다.</p>
        </template>
        <p v-if="warning" role="alert">{{warning}}</p>
        <div v-if="real" class="choices">
          <button v-if="!flood" class="primary" :disabled="busy||!target" @click="load()">{{busy?'조회 중…':'브이월드 건물 불러오기'}}</button>
          <button :class="flood?'primary':'preview'" :disabled="busy||!target||!terrainReady" @click="load(true)">{{busy?'자료 조회 중…':terrainReady?'침수 시뮬레이션 시작':'지형 준비 중…'}}</button>
          <button v-if="!flood" class="preview" :disabled="busy" @click="open(null)">가상 거리 보기</button>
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
.street-head button:focus-visible{outline:3px solid var(--scene-focus);outline-offset:2px}
.source{padding:8px 12px;text-align:right}
.panel span{display:block;color:var(--secondary);font-size:13px;margin-top:4px}
.prompt{width:min(500px,calc(100% - 32px));padding:24px;max-height:calc(100% - 104px);overflow:auto}
h2{font-size:18px;margin:0}
.prompt p{line-height:1.65;margin:16px 0}
.choices{flex-wrap:wrap}
.choices .preview{width:100%}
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
.info{position:absolute;top:136px;right:16px;max-width:calc(100% - 32px);overflow-wrap:anywhere;padding:12px}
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
.pick-mode,.find{display:flex;gap:8px;align-items:center}
.pick-mode{margin:20px 0 16px}
.pick-mode button{flex:1}
.pick-mode button[aria-pressed=true],.matches button[aria-pressed=true]{color:var(--action);border-color:var(--action);background:var(--selected)}
.prompt select,.prompt input{font-size:14px;padding:8px;min-height:40px;margin:0}
.prompt label select{margin-top:8px}
.find select{width:100px;flex-shrink:0}
.find button{flex-shrink:0;min-height:40px}
.matches{display:grid;gap:4px;max-height:24vh;overflow:auto;margin:8px 0}
.matches button{display:block;text-align:left;white-space:normal;overflow-wrap:anywhere}
.prompt .caption{font-size:13px;color:var(--secondary);margin:12px 0}
.street-head .back{display:flex;gap:8px;flex-wrap:wrap;flex-shrink:0}
.source{max-width:min(50%,420px);overflow-wrap:anywhere}
.source strong{display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
@media(max-width:560px){
  .prompt{padding:16px}
  .find{flex-wrap:wrap}
  .find select{width:100%}
  .find input{flex:1;min-width:0}
  .street-head .back{flex-direction:column;gap:4px}
  .source{max-width:calc(100% - 112px)}
  .info{top:136px}
}
</style>

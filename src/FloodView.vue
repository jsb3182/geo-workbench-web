<script setup lang="ts">
import {computed,onBeforeUnmount,onMounted,ref,shallowRef,watch,watchEffect} from 'vue'
import {ArrowLeft,Building2,ChevronDown,ChevronUp,CloudRain,MapPinned,Pause,Play,RotateCcw} from 'lucide-vue-next'
import type {Conditions,District,DepthFrame} from './floodModel'
import {floodScene,hues} from './floodScene'

const props=defineProps<{district:District,label:string}>()
const emit=defineEmits<{close:[],choose:[]}>()
const host=ref<HTMLElement>()
const rain=ref(80),duration=ref(60),loss=ref(10)
const frames=shallowRef<DepthFrame[]>([])
const playing=ref(false),busy=ref(false),index=ref(0),speed=ref(1)
const warning=ref(''),visible=ref(true),cell=ref(-1)
const compact=matchMedia('(max-width: 820px), (max-height: 640px)')
const expanded=ref(!compact.matches)
function layout(){expanded.value=!compact.matches}
const current=computed(()=>frames.value[index.value])
const end=computed(()=>frames.value.length-1)
const status=computed(()=>!current.value?'':!rain.value?'무강우':index.value*2<duration.value?'강우 중':'강우 종료')
const range=(Math.max(...props.district.heights)-Math.min(...props.district.heights)).toFixed(1)
const picked=computed(()=>{
  if(cell.value<0)return ''
  if(props.district.field.blocked[cell.value])return '건물 영역'
  return '선택 지점 '+((current.value?.depth[cell.value]??0)*100).toFixed(1)+' cm'
})
let scene:ReturnType<typeof floodScene>|undefined,worker:Worker|undefined
function stop(){playing.value=false}
function reset(){
  stop();frames.value=[];index.value=0;warning.value=''
  worker?.terminate();worker=undefined;busy.value=false
  scene?.show()
}
watch([rain,duration,loss],reset,{flush:'sync'})
function run(){
  if(!scene||busy.value)return
  reset()
  const conditions:Conditions={rain:rain.value,duration:duration.value,loss:loss.value}
  busy.value=true
  function finish(){
    busy.value=false;worker?.terminate();worker=undefined
  }
  function fail(){finish();warning.value='계산이 중단됐습니다. 조건을 바꾸거나 다른 지역을 선택하세요.'}
  try{
    const job=new Worker(new URL('./floodWorker.ts',import.meta.url),{type:'module'})
    worker=job
    job.onerror=()=>{if(job===worker)fail()}
    job.onmessage=({data})=>{
      if(job!==worker)return
      if(!data.frames?.length){fail();return}
      finish()
      frames.value=data.frames
      const auto=!document.hidden&&!matchMedia('(prefers-reduced-motion: reduce)').matches
      index.value=auto?0:duration.value/2
      playing.value=auto
      if(compact.matches)expanded.value=false
    }
    job.postMessage({field:props.district.field,conditions})
  }catch{fail()}
}
function toggle(){
  if(index.value===end.value)index.value=0
  playing.value=!playing.value
}
watchEffect(cleanup=>{
  if(!playing.value)return
  const timer=setInterval(()=>{
    if(index.value<end.value)index.value++
    if(index.value===end.value)stop()
  },340/speed.value)
  cleanup(()=>clearInterval(timer))
})
watch(current,frame=>scene?.show(frame))
function hidden(){if(document.hidden)stop()}
onMounted(()=>{
  try{scene=floodScene(host.value!,props.district,i=>cell.value=i)}
  catch{warning.value='지형을 표시할 수 없습니다. WebGL 2 지원과 그래픽 설정을 확인하세요.';return}
  compact.addEventListener('change',layout)
  document.addEventListener('visibilitychange',hidden)
  run()
})
onBeforeUnmount(()=>{
  compact.removeEventListener('change',layout)
  document.removeEventListener('visibilitychange',hidden)
  stop();worker?.terminate();worker=undefined;scene?.dispose()
})
</script>
<template>
  <section class="basin" aria-label="지형 침수 시뮬레이션">
    <div class="top">
      <button @click="emit('close')"><ArrowLeft/>지도 복귀</button>
      <strong>{{label}} 침수 실험</strong>
      <button @click="emit('choose')"><MapPinned/>다른 지역</button>
    </div>
    <div class="stage">
      <div class="world" ref="host"></div>
      <div class="settings-box">
        <button class="title" :aria-expanded="expanded" @click="expanded=!expanded">
          <CloudRain/>강우 조건 <ChevronUp v-if="expanded"/><ChevronDown v-else/>
        </button>
        <div v-show="expanded" class="fields">
          <label>강우 강도
            <select v-model.number="rain">
              <option v-for="v in [0,20,40,60,80,100,150,200]" :value="v" :key="v">{{v}} mm/h</option>
            </select>
          </label>
          <label>지속 시간
            <select v-model.number="duration">
              <option v-for="v in [30,60,120]" :value="v" :key="v">{{v}}분</option>
            </select>
          </label>
          <label>배수·침투
            <select v-model.number="loss">
              <option v-for="v in [0,10,20,30,50,80]" :value="v" :key="v">{{v}} mm/h</option>
            </select>
          </label>
          <button class="primary" @click="run" :disabled="busy">{{busy?'계산 중…':'다시 계산'}}</button>
          <p>브이월드 지형 L{{district.level}}<br>표고차 {{range}} m / 4 m 계산 격자<br>건물 외곽 {{district.buildings.length.toLocaleString('ko-KR')}}개</p>
          <p v-if="district.buildings.length">층당 3.2m로 높이를 추정합니다. 화면에서 건물을 숨겨도 빗물은 외곽을 따라 흐릅니다.</p>
          <p v-else>조회된 건물이 없어 지형만으로 계산했습니다.</p>
          <a href="./guides/spatial-analysis/#rainfall" target="_blank" rel="noopener">계산 방법과 한계</a>
        </div>
      </div>
      <div class="controls-box" :class="{covered:expanded}">
        <button aria-label="건물 표시" :aria-pressed="visible" @click="visible=!visible;scene?.buildings(visible)"><Building2/>건물</button>
        <button @click="scene?.reset(true)">평면</button>
        <button @click="scene?.reset(false)"><RotateCcw/>3D</button>
      </div>
      <div class="probe">{{picked||'지면을 눌러 수심 확인'}}</div>
      <div class="north"><span>320 m × 320 m</span></div>
    </div>
    <div class="deck">
      <div v-if="warning" role="alert">{{warning}}</div>
      <div v-else-if="!current" role="status">{{busy?'지형과 건물 사이의 빗물 흐름을 계산하고 있습니다.':'조건이 바뀌었습니다. 다시 계산을 누르세요.'}}</div>
      <template v-else>
        <div class="reads">
          <b>{{status}}</b>
          <span>1cm 이상 <strong data-testid="wet">{{current.area.toLocaleString('ko-KR')}} m²</strong></span>
          <span>최대 수심 <strong>{{(current.max*100).toFixed(1)}} cm</strong></span>
          <div class="legend-row">
            <span v-for="(name,i) in ['1~10','10~30','30~50','50+ cm']" :key="name"><i :style="{background:hues[i]}"/>{{name}}</span>
          </div>
        </div>
        <div class="scrub">
          <button class="play" :aria-label="playing?'침수 일시정지':'침수 재생'" @click="toggle"><Pause v-if="playing"/><Play v-else/></button>
          <time>{{index*2}} / {{end*2}}분</time>
          <input aria-label="침수 경과 시간" :aria-valuetext="index*2+'분'" type="range" min="0" :max="end" v-model.number="index" @input="stop">
          <select v-model.number="speed" aria-label="침수 재생 속도">
            <option v-for="n in [.5,1,2,4]" :value="n" :key="n">{{n}}×</option>
          </select>
          <button aria-label="맨 처음으로" @click="stop();index=0"><RotateCcw/></button>
        </div>
      </template>
      <div class="notice-row">
        <span>{{duration}}분간 {{rain}} mm/h 강우 후 60분 관찰</span>
        <strong>가상 강우 실험입니다. 재난 예보나 대피 판단에 사용하지 마세요.</strong>
      </div>
    </div>
  </section>
</template>

<style scoped>
.basin{display:grid;grid-template-rows:auto minmax(0,1fr) auto;background:var(--surface);color:var(--ink);position:absolute;inset:0;font-size:14px}
.top,.reads,.scrub,.notice-row,.legend-row,.legend-row span,.controls-box,.fields label{display:flex;align-items:center;gap:12px}
.top{background:var(--paper);padding:12px 16px;border-bottom:1px solid var(--edge)}
.top strong{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:16px}
button,select{padding:8px 12px;gap:4px;min-height:36px;font-size:14px;margin:0;width:auto}
.stage,.world{min-height:0;position:relative;overflow:hidden}
.stage{background:linear-gradient(var(--scene-hint),var(--surface))}
.world{position:absolute;inset:0;cursor:grab}
.settings-box,.controls-box,.probe,.north{position:absolute;background:var(--paper);box-shadow:0 4px 16px var(--scene-shadow);border-radius:8px}
.settings-box{left:16px;top:16px;max-height:calc(100% - 32px);overflow:auto;z-index:1}
.title{border:0;width:100%;justify-content:flex-start}
.title :last-child{margin-left:auto}
.fields{width:256px;padding:8px 16px 16px}
.fields label{justify-content:space-between;margin:0 0 8px}
.fields select{width:116px}
.fields p,.fields a{font-size:13px;line-height:1.6;color:var(--secondary)}
.fields a{color:var(--action)}
.fields p{margin:12px 0}
.primary{width:100%}
.controls-box{right:16px;top:16px;padding:4px;gap:4px}
.controls-box button{border:0}
.controls-box button[aria-pressed=true]{background:var(--selected);color:var(--action)}
.probe,.north{bottom:12px;padding:8px 12px;font-size:13px}
.north{left:16px}
.probe{right:16px}
.deck{background:var(--scene-panel);color:var(--scene-white);padding:16px max(20px,calc(50% - 520px)) 20px}
.reads,.notice-row{justify-content:space-between;flex-wrap:wrap}
.reads b{color:var(--scene-water)}
.reads strong{font:600 17px var(--number);margin-left:4px}
.legend-row span{font-size:13px;gap:4px}
.legend-row i{display:block;width:12px;height:12px;border:1px solid var(--scene-hint)}
.scrub{margin:12px 0}
.scrub input{flex:1;min-width:56px;accent-color:var(--scene-water);margin:0;padding:0;cursor:pointer}
.scrub button,.scrub select{background:var(--scene-menu);color:var(--scene-white);border:1px solid var(--scene-input)}
.scrub button:hover,.scrub .play{background:var(--scene-selected);color:var(--scene-ink)}
.scrub time{font:600 15px var(--number);min-width:112px}
.notice-row{color:var(--scene-hint);font-size:13px;gap:4px;margin-top:8px}
.notice-row strong{color:var(--scene-focus)}
.deck :focus-visible{outline:3px solid var(--scene-focus);outline-offset:2px}
@media(max-width:820px){
  .reads,.scrub{gap:8px}
  .legend-row{width:100%;justify-content:space-between;gap:4px}
  .notice-row{flex-direction:column;align-items:flex-start}
}
@media(max-width:600px){
  .basin,.reads strong,.top strong{font-size:13px}
  .top{padding:8px;gap:8px}
  .settings-box{left:8px;top:8px;max-height:calc(100% - 16px)}
  .controls-box{right:8px;top:8px;padding:0}
  .controls-box button,.title,button,select{font-size:12px;padding:8px}
  .controls-box button svg{display:none}
  .deck{padding:12px 12px max(12px,env(safe-area-inset-bottom))}
  .reads,.scrub{gap:4px}
  .scrub{margin:8px 0}
  .scrub time{font-size:12px;min-width:84px}
  .notice-row,.legend-row span,.north,.probe{font-size:12px}
  .probe,.north{padding:4px 8px}
  .north{left:8px}.probe{right:8px}
  .covered{display:none}
}
@media(max-height:510px){
  .top{padding:4px 8px}.deck{padding:8px 12px}
  .north,.notice-row span{display:none}
  .scrub{margin:4px 0}
}
</style>

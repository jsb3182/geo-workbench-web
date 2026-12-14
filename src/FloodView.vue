<script setup lang="ts">
import {computed,nextTick,onBeforeUnmount,onMounted,ref,shallowRef,watch,watchEffect} from 'vue'
import {ArrowLeft,Building2,ChevronDown,ChevronUp,ChartLine,Clock3,CloudRain,MapPinned,Pause,Play,RotateCcw} from 'lucide-vue-next'
import {changeLabels,wetChange,type Conditions,type District,type Result,type FloodLayer} from './floodModel'
import {depthLabel,floodTiming,timingBands,type TimingMode} from './floodTiming'
import FloodTiming from './FloodTiming.vue'
import FloodChart from './FloodChart.vue'
import FloodCompare from './FloodCompare.vue'
import FloodSave from './FloodSave.vue'
import {addPoint,type Point,type Label} from './floodPoints'
import {floodScene,hues} from './floodScene'

const props=defineProps<{district:District,label:string}>()
const emit=defineEmits<{close:[],choose:[]}>()
const host=ref<HTMLElement>()
const a=ref<Conditions>({rain:80,duration:60,loss:10}),b=ref<Conditions>({rain:80,duration:60,loss:30})
const compared=ref(false),layer=ref<FloodLayer>('a')
const plans=computed(()=>compared.value?[a.value,b.value]:[a.value])
const result=shallowRef<Result>()
const timeMode=ref<TimingMode>(),timeB=ref(false),onlyEnd=ref(false)
const timeFrames=computed(()=>timeMode.value?(timeB.value?result.value?.comparison:result.value?.frames):undefined)
const timing=computed(()=>timeFrames.value&&floodTiming(timeFrames.value))
const bands=computed(()=>timing.value&&timeMode.value?timingBands(timing.value,timeMode.value):undefined)
const timeMap=computed(()=>bands.value&&timeMode.value?{
  mode:timeMode.value,cells:bands.value.cells,endWet:onlyEnd.value?timing.value?.endWet:undefined
}:undefined)
const chart=ref(false),chartButton=ref<HTMLButtonElement>()
function openChart(){
  stop()
  if(timeMode.value)layer.value=timeB.value?'b':'a'
  if(layer.value==='change')layer.value='a'
  timeMode.value=undefined
  chart.value=true
}
function closeChart(){
  chart.value=false
  nextTick(()=>chartButton.value?.focus())
}
function toggleTime(){
  stop();chart.value=false
  if(timeMode.value){timeMode.value=undefined;return}
  timeB.value=layer.value==='b'
  onlyEnd.value=false
  timeMode.value='first'
}
const measures=[
  {key:'rain',label:'강우 강도',values:[0,20,40,60,80,100,150,200],unit:' mm/h'},
  {key:'duration',label:'지속 시간',values:[30,60,120],unit:'분'},
  {key:'loss',label:'배수·침투',values:[0,10,20,30,50,80],unit:' mm/h'}
] as const
const playing=ref(false),busy=ref(false),index=ref(0),speed=ref(1)
const warning=ref(''),visible=ref(true),cell=ref(-1)
const points=shallowRef<Point[]>([]),labels=shallowRef<Label[]>([])
const hint=ref('')
function pick(i:number){
  if(points.value.length){
    const next=addPoint(points.value,i,props.district.field.blocked)
    if(typeof next==='string'){hint.value=next;return}
    stop()
    points.value=next;hint.value=''
  }
  cell.value=i
  if(!openCell.value)chart.value=false
}
function togglePoints(){
  stop()
  points.value=points.value.length?[]:[{id:1,cell:cell.value}]
  hint.value=''
  if(points.value.length)expanded.value=false
}
function removePoint(id:number){
  stop()
  points.value=points.value.filter(p=>p.id!==id)
  hint.value=''
  if(!points.value.length){
    cell.value=-1
    chart.value=false
    nextTick(()=>host.value?.focus({preventScroll:true}))
  }else if(!points.value.some(p=>p.cell===cell.value))cell.value=points.value[0].cell
}
watch(chart,open=>{if(!open)points.value=[]})
// 그래프 전환에 따른 높이 변경을 반영한 뒤 지도 번호를 투영한다.
watch([cell,points,chart],([i,list])=>scene?.mark(i,list),{flush:'post'})
const compact=matchMedia('(max-width: 820px), (max-height: 640px)')
const expanded=ref(!compact.matches)
function layout(){expanded.value=!compact.matches&&!points.value.length}
const current=computed(()=>layer.value==='b'?result.value?.comparison?.[index.value]:result.value?.frames[index.value])
const end=computed(()=>(result.value?.frames.length??1)-1)
const selected=computed(()=>(timeMode.value?timeB.value:layer.value==='b')?b.value:a.value)
const status=computed(()=>!current.value?'':!selected.value.rain?'무강우':index.value*2<selected.value.duration?'강우 중':'강우 종료')
const range=(Math.max(...props.district.heights)-Math.min(...props.district.heights)).toFixed(1)
const openCell=computed(()=>cell.value>=0&&!props.district.field.blocked[cell.value])
const picked=computed(()=>{
  if(cell.value<0)return ''
  if(props.district.field.blocked[cell.value])return '건물 영역'
  if(!result.value)return ''
  if(timing.value){
    const t=timing.value,k=cell.value
    if(t.first[k]<0)return '침수 기록 없음 · 전체 시간 1cm 미만'
    const tail=t.endWet[k]?'종료 시 침수':onlyEnd.value?'필터 제외':'종료 시 1cm 미만'
    return '첫 침수 '+t.first[k]+'분 · 누적 '+t.duration[k]+'분 · '+t.events[k]+'회 · '+tail
  }
  const av=result.value.frames[index.value].depth[cell.value]
  const bv=result.value.comparison?.[index.value].depth[cell.value]
  if(bv===undefined)return '선택 지점 '+depthLabel(av)
  const pair='A '+depthLabel(av)+' / B '+depthLabel(bv)
  if(layer.value!=='change')return pair
  const diff=Number(((bv-av)*100).toFixed(1))
  return changeLabels[wetChange(av,bv)]+' · '+pair+' · B − A '+(diff>0?'+':'')+diff.toFixed(1)+' cm'
})
let scene:ReturnType<typeof floodScene>|undefined,worker:Worker|undefined
function stop(){playing.value=false}
function reset(){
  stop();chart.value=false;timeMode.value=undefined;result.value=undefined;layer.value='a';index.value=0;warning.value=''
  worker?.terminate();worker=undefined;busy.value=false
  scene?.show()
}
watch([a,b,compared],reset,{deep:true,flush:'sync'})
function compare(){
  if(!compared.value){
    b.value={...a.value,loss:a.value.loss===30?10:30}
  }
  compared.value=!compared.value
}
function run(){
  if(!scene||busy.value)return
  reset()
  const conditions={a:{...a.value},b:compared.value?{...b.value}:undefined}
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
      result.value=data
      const auto=!document.hidden&&!matchMedia('(prefers-reduced-motion: reduce)').matches
      index.value=auto?0:a.value.duration/2
      playing.value=auto
      if(compact.matches)expanded.value=false
    }
    job.postMessage({field:props.district.field,...conditions})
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
watch([current,layer,timeMap],([frame,mode,map])=>{
  scene?.show(frame,!map&&mode==='change'?result.value?.comparison?.[index.value]:undefined,map)
})
function hidden(){if(document.hidden)stop()}
onMounted(()=>{
  try{scene=floodScene(host.value!,props.district,pick,pins=>labels.value=pins)}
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
      <strong :title="label">{{label}} 침수 실험</strong>
      <FloodSave :district="district" :result="result" :index="index" @stop="stop"/>
      <button @click="emit('choose')"><MapPinned/>다른 지역</button>
    </div>
    <div class="stage">
      <div class="world" ref="host" tabindex="-1" aria-label="침수 지형"></div>
      <svg v-if="points.length" class="pins" aria-hidden="true">
        <g v-for="p in labels" :key="p.id" :class="'point-'+p.id">
          <line :x1="p.x" :x2="p.left" :y1="p.y" :y2="p.top"/>
          <circle :cx="p.x" :cy="p.y" r="3"/>
          <circle :cx="p.left" :cy="p.top" r="11"/>
          <text :x="p.left" :y="p.top" dy=".35em" text-anchor="middle">{{p.id}}</text>
        </g>
      </svg>
      <div class="settings-box">
        <button class="title" :aria-expanded="expanded" @click="expanded=!expanded">
          <CloudRain/>강우 조건 <ChevronUp v-if="expanded"/><ChevronDown v-else/>
        </button>
        <div v-show="expanded" class="fields" :class="{dual:compared}">
          <div class="inputs">
            <template v-if="compared"><span/><b>A 기준</b><b>B 비교</b></template>
            <template v-for="m in measures" :key="m.key">
              <span>{{m.label}}</span>
              <select v-for="(plan,i) in plans" :key="i" v-model.number="plan[m.key]" :aria-label="(i?'B ':compared?'A ':'')+m.label">
                <option v-for="v in m.values" :value="v" :key="v">{{v}}{{m.unit}}</option>
              </select>
            </template>
          </div>
          <button class="compare-toggle" @click="compare">{{compared?'비교 조건 삭제':'비교 조건 추가'}}</button>
          <button class="primary" @click="run" :disabled="busy">{{busy?'계산 중…':compared?'두 조건 계산':'다시 계산'}}</button>
          <p>{{district.source==='practice'?'수림동 합성 지형':'브이월드 지형 L'+district.level}}<br>표고차 {{range}} m / 4 m 계산 격자<br>건물 외곽 {{district.buildings.length.toLocaleString('ko-KR')}}개</p>
          <p v-if="district.buildings.length">층당 3.2m로 높이를 추정합니다. 화면에서 건물을 숨겨도 빗물은 외곽을 따라 흐릅니다.</p>
          <p v-else>조회된 건물이 없어 지형만으로 계산했습니다.</p>
          <a :href="chart?'./guides/spatial-analysis/#rain-depth':timeMode?'./guides/spatial-analysis/#rain-time':'./guides/spatial-analysis/#rainfall'" target="_blank" rel="noopener">계산 방법과 한계</a>
        </div>
      </div>
      <div class="controls-box" :class="{covered:expanded}">
        <button v-if="result" class="time-map" :aria-pressed="!!timeMode" @click="toggleTime"><Clock3/>시간 지도</button>
        <button aria-label="건물 표시" :aria-pressed="visible" @click="visible=!visible;scene?.buildings(visible)"><Building2/>건물</button>
        <button @click="scene?.reset(true)">평면</button>
        <button @click="scene?.reset(false)"><RotateCcw/>3D</button>
      </div>
      <div v-if="points.length" class="probe" role="status">
        {{hint||(points.length===3?'3곳 선택 완료':'지면을 눌러 추가 ('+points.length+'/3)')}}
      </div>
      <div v-else class="probe">
        <span>{{picked||(timeMode?'지면을 눌러 침수 시간 확인':'지면을 눌러 수심 확인')}}</span>
        <button v-if="result&&openCell&&!chart" ref="chartButton" @click="openChart"><ChartLine/>수심 그래프</button>
      </div>
      <div v-if="!compared&&!timeMode&&!openCell" class="north"><span>320 m × 320 m</span></div>
    </div>
    <div class="deck">
      <div v-if="warning" role="alert">{{warning}}</div>
      <div v-else-if="!current" role="status">{{busy?'빗물의 흐름을 계산하고 있습니다.':compared?'같은 지형에서 비교하려면 두 조건 계산을 누르세요.':'조건이 바뀌었습니다. 다시 계산을 누르세요.'}}</div>
      <FloodTiming v-else-if="timeMode&&timing&&bands" :timing="timing" :bands="bands" :paired="compared"
        v-model:mode="timeMode" v-model:plan-b="timeB" v-model:only-end="onlyEnd" @close="toggleTime"/>
      <template v-else>
        <FloodChart v-if="chart&&result" v-model="layer" :result="result" :cell="cell" :index="index"
          :points="points" @toggle="togglePoints" @remove="removePoint"
          @seek="i=>{stop();index=i}" @close="closeChart"/>
        <FloodCompare v-else-if="result?.comparison" v-model="layer" :result="result" :index="index"/>
        <div v-if="!chart&&layer!=='change'" class="reads" :class="{paired:compared}">
          <b>{{compared?(layer==='b'?'B 비교 / ':'A 기준 / '):''}}{{status}}</b>
          <template v-if="!compared">
          <span>1cm 이상 <strong data-testid="wet">{{current.area.toLocaleString('ko-KR')}} m²</strong></span>
          <span>최대 수심 <strong>{{(current.max*100).toFixed(1)}} cm</strong></span>
          </template>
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
        <span v-if="!timeMode&&layer==='change'">B − A · 공통 침수 구역은 수심 차이 1cm 기준입니다.</span>
        <span v-else>강우 {{selected.rain}} mm/h ({{selected.duration}}분), 배수·침투 {{selected.loss}} mm/h{{compared||timeMode?'':', 이후 60분 관찰'}}</span>
        <strong>가상 실험입니다. 재난 예보나 대피 판단에 쓰지 마세요.</strong>
      </div>
    </div>
  </section>
</template>

<style scoped>
.basin{display:grid;grid-template-columns:minmax(0,1fr);grid-template-rows:auto minmax(0,1fr) auto;background:var(--surface);color:var(--ink);position:absolute;inset:0;font-size:14px}
.top,.reads,.scrub,.notice-row,.legend-row,.legend-row span,.controls-box{display:flex;align-items:center;gap:12px}
.top{background:var(--paper);padding:12px 16px;border-bottom:1px solid var(--edge)}
.top strong{min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:16px}
button,select{padding:8px 12px;gap:4px;min-height:36px;font-size:14px;margin:0;width:auto}
.stage,.world{min-height:0;position:relative;overflow:hidden}
.pins{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.pins line,.pins circle{stroke:var(--scene-panel);stroke-width:2;fill:currentColor}
.pins text{fill:var(--scene-panel);font:700 13px var(--number)}
.stage{background:linear-gradient(var(--scene-hint),var(--surface))}
.world{position:absolute;inset:0;cursor:grab}
.settings-box,.controls-box,.probe,.north{position:absolute;background:var(--paper);box-shadow:0 4px 16px var(--scene-shadow);border-radius:8px}
.settings-box{max-width:calc(100% - 32px);left:16px;top:16px;max-height:calc(100% - 32px);overflow:auto;z-index:1}
.title{border:0;width:100%;justify-content:flex-start}
.title :last-child{margin-left:auto}
.fields{width:256px;padding:8px 16px 16px}
.fields.dual{width:344px;max-width:100%}
.inputs{display:grid;grid-template-columns:1fr 116px;align-items:center;gap:8px}
.dual .inputs{grid-template-columns:max-content repeat(2,minmax(0,1fr));text-align:center}
.inputs span{text-align:left}
.inputs b{font-size:13px}
.inputs select{width:100%;min-width:0}
.dual select{padding:4px;font-size:13px}
.compare-toggle{width:100%;margin:12px 0 8px;color:var(--action)}
.paired{margin-top:8px}
.fields p,.fields a{font-size:13px;line-height:1.6;color:var(--secondary)}
.fields a{color:var(--action)}
.fields p{margin:12px 0}
.primary{width:100%}
.controls-box{right:16px;top:16px;padding:4px;gap:4px}
.controls-box button{border:0}
.controls-box .time-map{color:var(--action);font-weight:700}
.controls-box .time-map[aria-pressed=true]{background:var(--action);color:var(--paper)}
.controls-box button[aria-pressed=true]{background:var(--selected);color:var(--action)}
.probe,.north{bottom:12px;padding:8px 12px;font-size:13px}
.north{left:16px}
.probe button{pointer-events:auto;min-height:32px;padding:4px 8px;color:var(--action);border-color:var(--action)}
.probe{display:flex;align-items:center;gap:8px;right:16px;pointer-events:none;max-width:calc(100% - 32px);line-height:1.4}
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
  .top strong{white-space:normal;max-height:2.6em;line-height:1.3;overflow-wrap:anywhere}
  .top>button{padding:4px;flex-shrink:0}
  .top>button svg{display:none}
  .fields.dual{padding:8px 8px 12px}
  .inputs{gap:4px}
  .dual select{font-size:12px}
  .paired{margin:4px 0}
  .paired .legend-row{width:auto;flex:1}
  .paired .legend-row span{font-size:11px}
  .paired b{font-size:11px}
  .settings-box{left:8px;top:8px;max-height:calc(100% - 16px)}
  .controls-box{right:8px;top:8px;padding:0}
  .controls-box button,.title,button,select{font-size:12px;padding:8px}
  .controls-box button svg{display:none}
  .deck{padding:12px 12px max(12px,env(safe-area-inset-bottom))}
  .reads,.scrub{gap:4px}
  .scrub{margin:8px 0}
  .scrub time{font-size:12px;min-width:84px}
  .notice-row,.legend-row span,.north,.probe{font-size:12px}
  .notice-row{gap:4px}
  .probe{max-width:calc(100% - 16px)}
  .probe button svg{display:none}
  .probe,.north{padding:4px 8px}
  .north{left:8px}.probe{right:8px}
  .covered{display:none}
}
@media(max-width:355px){.paired .legend-row{width:100%;flex:auto}}
@media(max-width:355px),(min-width:540px) and (max-width:680px) and (max-height:540px){
  .title svg:first-child{display:none}
  .controls-box{gap:0}
  .controls-box button,.title{padding:4px}
}
@media(max-height:510px){
  .top{padding:4px 8px}.deck{padding:8px 12px}
  .north,.notice-row span,.paired .legend-row{display:none}
  .scrub{margin:4px 0}
}
@media(min-width:540px) and (max-height:540px){
  .basin{grid-template-columns:minmax(0,1fr) clamp(300px,50vw,348px)}
  .top{grid-column:1/-1}
  .deck{display:flex;flex-direction:column;justify-content:safe center;gap:8px;overflow:auto;padding:8px 12px}
  .notice-row,.reads{font-size:12px;gap:4px}
  .scrub{gap:4px}
  .scrub time{font-size:12px;min-width:80px}
  .scrub button,.scrub select{font-size:12px;padding:4px 8px}
  .fields.dual{padding:8px}
  .inputs{gap:4px}
  .inputs select{font-size:12px}
  .controls-box button svg,.covered{display:none}
  .controls-box button,.title{padding:4px;font-size:12px}
  .settings-box{left:8px;top:8px;max-width:calc(100% - 16px);max-height:calc(100% - 16px)}
  .controls-box{right:8px;top:8px;padding:0}
  .probe{font-size:12px;padding:4px 8px;right:8px;max-width:calc(100% - 16px)}
  .notice-row span{display:none}
  .dual .inputs select{font-size:12px;padding:2px}
}
@media(min-width:540px) and (max-height:400px){
  .deck:has(.multi){gap:0;padding-block:4px}
}
@media(min-width:540px) and (max-height:350px){
  .deck{gap:0;padding:4px 8px}
  .notice-row{margin:0;font-size:11px}
  .scrub{margin:4px 0}
}
</style>

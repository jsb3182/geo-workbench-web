<script setup lang="ts">
import {computed,markRaw,onBeforeUnmount,ref,shallowRef,watch} from 'vue'
import {Blend,ChevronDown,Download,Eye,EyeOff,ScanSearch,Table2,X} from 'lucide-vue-next'
import type {Feature} from 'geojson'
import {maxLayers,webBudget,type Layer,type Task} from './snap'
import type {Sheet} from './snapLayers'

const props=defineProps<{layers:Layer[],stack:Sheet[],selections:Record<number,number[]>,busy:boolean}>()
const emit=defineEmits<{fit:[sheet:Sheet],table:[sheet:Sheet],save:[layer:Layer]}>()
const overlay=defineModel<Sheet>()
const open=ref(false),running=ref(false),message=ref('')
const output=shallowRef<{layer:Layer,area:number}>()
const choices=ref([{name:'A',index:0,scope:'all'},{name:'B',index:1,scope:'all'}])
const selected=(i:number)=>props.selections[i]??[]
const sheet=(i:number)=>props.stack.find(s=>s.index===i)!
const area=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:3})
const problem=computed(()=>{
  if(choices.value[0].index===choices.value[1].index)return '서로 다른 두 레이어를 선택하세요.'
  for(const {name,index,scope} of choices.value){
    if(!props.layers[index]?.crs||!sheet(index)?.rows.length)return name+' 레이어의 좌표계를 확인하세요.'
    if(props.layers[index].xyOnly===false)return name+' 레이어는 2차원 면으로 변환해 주세요.'
    if(scope==='selected'&&!selected(index).length)return name+' 속성표에서 면을 선택하거나 전체 면으로 바꾸세요.'
  }
  return ''
})
// 검수 중인 스냅의 보정 이력과 독립적으로 중단할 수 있게 한다.
let worker:Worker|undefined,deadline:number|undefined
function stop(){
  window.clearTimeout(deadline)
  worker?.terminate()
  worker=undefined
  running.value=false
}
function clear(){
  stop()
  output.value=undefined
  overlay.value=undefined
  message.value=''
}
onBeforeUnmount(stop)
watch(()=>props.layers,()=>{
  clear()
  if(choices.value.some(c=>!props.layers[c.index]))choices.value.forEach((c,i)=>c.index=i)
})
watch(choices,clear,{deep:true})
watch(()=>props.selections,(now,before)=>{
  if(choices.value.some(c=>c.scope==='selected'&&now[c.index]!==before[c.index]))clear()
})
function calculate(){
  if(props.busy||problem.value||running.value)return
  clear()
  const [a,b]=choices.value.map(({index,scope})=>({
    layer:props.layers[index],ids:scope==='selected'?[...selected(index)]:undefined
  }))
  const failed=()=>{stop();message.value='교차 계산에 실패했습니다. 경계와 좌표계를 확인하세요.'}
  try{
    const job=new Worker(new URL('./snap.worker.ts',import.meta.url),{type:'module'})
    worker=job
    running.value=true
    job.onmessage=({data}:MessageEvent<{error?:string,layer:Layer,area:number,map:Feature[]}>)=>{
      if(job!==worker)return
      stop()
      if(data.error){message.value=data.error;return}
      if(!data.map.length){message.value='겹치는 면이 없습니다. 점과 선으로만 닿는 경계는 제외합니다.';return}
      output.value={layer:data.layer,area:data.area}
      const result={index:maxLayers,rows:markRaw(data.map),color:'#8625ac',shown:true,transparency:0}
      overlay.value=result
      emit('fit',result)
    }
    job.onerror=()=>{if(worker===job)failed()}
    deadline=window.setTimeout(()=>{stop();message.value='60초가 지나 중단했습니다. 선택 범위를 줄여 주세요.'},webBudget.timeout)
    job.postMessage({action:'intersect',a,b} satisfies Task)
  }catch{failed()}
}
</script>

<template>
  <section class="cross" aria-label="교차 영역 추출">
    <button class="expand" :aria-expanded="open" @click="open=!open">
      <Blend/>교차 영역 추출<ChevronDown/>
    </button>
    <div v-if="open" class="inputs">
      <p>두 레이어가 겹치는 부분만 새 면으로 만듭니다. 표에서 고른 면은 표를 닫아도 유지됩니다.</p>
      <div v-for="c in choices" :key="c.name" class="operand">
        <label><b :style="{color:sheet(c.index)?.color}">{{c.name}}</b>
          <select :aria-label="c.name+' 입력 레이어'" v-model.number="c.index">
            <option v-for="(l,i) in layers" :key="i" :value="i">{{l.name}}</option>
          </select>
        </label>
        <button :aria-label="c.name+' 속성표 열기'" title="속성표에서 선택" @click="emit('table',sheet(c.index))"><Table2/></button>
        <div class="scope">
          <small>{{layers[c.index]?.crs==='wkt'?'파일 좌표계':layers[c.index]?.crs?'EPSG:'+layers[c.index].crs:'좌표계 미정'}}</small>
          <select v-model="c.scope" :aria-label="c.name+' 범위'">
            <option value="all">전체 면 ({{layers[c.index]?.faces.length}})</option>
            <option value="selected">선택한 면 ({{selected(c.index).length}})</option>
          </select>
        </div>
      </div>
      <p v-if="problem" role="status">{{problem}}</p>
      <p v-else>EPSG:5186 기준 · 같은 곳도 서로 다른 면 쌍이면 면적에 각각 더합니다.</p>
      <button v-if="running" class="primary" @click="clear">교차 계산 중 · 취소</button>
      <button v-else class="primary" :disabled="!!problem||busy" @click="calculate"><Blend/>교차 계산</button>
      <p role="status" v-if="message">{{message}}</p>
    </div>
    <div class="answer" v-if="output&&overlay">
      <div class="heading">
        <button title="지도 표시 전환" aria-label="교차 결과 표시" :aria-pressed="overlay.shown" @click="overlay.shown=!overlay.shown">
          <Eye v-if="overlay.shown"/><EyeOff v-else/>
        </button>
        <i :style="{backgroundColor:overlay.color}"/><strong>교차 결과</strong>
        <button title="교차 결과 확대" aria-label="교차 결과 확대" @click="emit('fit',overlay)"><ScanSearch/></button>
        <button title="교차 결과 삭제" aria-label="교차 결과 삭제" @click="clear"><X/></button>
      </div>
      <strong role="status">{{output.layer.faces.length.toLocaleString()}}건 · {{output.area<.001?'0.001 미만':area.format(output.area)}} m²</strong>
      <label class="opacity">투명도<input type="range" min="0" max="100" v-model.number="overlay.transparency" aria-label="교차 결과 투명도">
        <span>{{overlay.transparency}}%</span>
      </label>
      <p>두 원본의 행 번호와 교차 면적을 저장합니다.</p>
      <button :disabled="busy" @click="emit('save',output.layer)"><Download/>교차 결과 GeoPackage</button>
    </div>
  </section>
</template>

<style scoped>
.cross{border-block:1px solid var(--edge);margin-bottom:16px}
.expand{width:100%;border:0;justify-content:flex-start;color:var(--action);padding:8px 4px}
.expand svg:last-child{margin-left:auto}
.expand[aria-expanded=true] svg:last-child{transform:rotate(180deg)}
.inputs,.answer{display:grid;gap:12px;padding:8px 0 16px;grid-template-columns:minmax(0,1fr)}
.cross p{margin:0;font-size:13px;line-height:1.5;color:var(--secondary)}
.operand{display:grid;grid-template-columns:minmax(0,1fr) 36px;gap:4px}
.operand label,.scope{display:flex;align-items:center;gap:8px;min-width:0}
.operand b{font:600 14px var(--number)}
.operand select{margin:0;flex:1;min-width:0;width:0;padding:8px;font-size:14px}
.operand button,.answer .heading button{padding:8px}
.scope{grid-column:1/-1;justify-content:space-between}
.scope small{font:12px var(--number);color:var(--secondary)}
.scope select{flex:0 1 156px;background:var(--surface);font-size:13px}
.answer{border-top:1px solid var(--edge);gap:8px}
.answer .heading{gap:4px}
.answer i{width:12px;height:12px;border-radius:2px;margin-left:4px}
.answer .heading strong{flex:1}
.answer [aria-pressed=true]{color:var(--action)}
.answer>strong{font:600 16px var(--number);overflow-wrap:anywhere}
</style>

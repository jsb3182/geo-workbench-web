<script setup lang="ts">
import {computed,markRaw,onBeforeUnmount,ref,watch} from 'vue'
import {Blend,Combine,Radius,Download,Eye,EyeOff,ScanSearch,Table2,X} from 'lucide-vue-next'
import type {Feature} from 'geojson'
import DissolveGroups from './DissolveGroups.vue'
import {tableKeys,maxLayers,bufferSpec,validDistance,overlayNames,type OverlayMode,webBudget,type Layer,type Task} from './snap'
import type {Sheet,AnalysisSheet} from './snapLayers'

const props=defineProps<{layers:Layer[],stack:Sheet[],selections:Record<number,number[]>,busy:boolean}>()
const emit=defineEmits<{fit:[sheet:Sheet],extent:[rows:Feature[]],table:[sheet:Sheet],save:[layer:Layer,mode:OverlayMode]}>()
const overlays=defineModel<AnalysisSheet[]>({required:true})
type Method=Exclude<OverlayMode,'ring'>
const mode=ref<Method>(props.layers.length===1?'dissolve':'intersection')
const methods=computed<Method[]>(()=>props.layers.length===1?['dissolve','buffer']:['intersection','clip','difference','dissolve','buffer'])
const single=computed(()=>mode.value==='dissolve'||mode.value==='buffer')
const distance=ref<number|''>(50),merge=ref(true)
const footprint=ref<{source:number,ring:number,full:number}>()
const field=ref(-1)
const titles={intersection:'교차 영역 추출',clip:'잘라내기',difference:'차집합',dissolve:'디졸브',buffer:'버퍼'}
const colors={intersection:'#8625ac',clip:'#006d67',difference:'#ae3970',dissolve:'#156344',buffer:'#1761af',ring:'#ab4909'}
const help={
  buffer:'필지에서 지정한 거리까지 넓힌 범위와 원본을 뺀 바깥 띠를 만듭니다.',
  dissolve:'같은 값의 면을 합치고 그룹 안의 중복 면적을 뺍니다.',
  intersection:'A와 B가 겹치는 부분을 면 쌍별로 만듭니다.',
  clip:'A 중 B 안에 들어가는 부분을 남깁니다.',
  difference:'A에서 B와 겹치는 부분을 뺍니다.'
}
const open=ref(false),running=ref(false),message=ref('')
type Output={layer:Layer,area:number,map:Feature[]}
type Response={error:string}|{buffer:Output,ring:Output,sourceArea:number}|{intersection:Output}|{dissolve:Output}|{clip:Output,difference:Output,checked:number,inputArea:number}
const balance=ref<{source:string,inside:number,outside:number,percent:number}>()
const choices=ref([{name:'A',index:0,scope:'all'},{name:'B',index:1,scope:'all'}])
const inputs=computed(()=>single.value?choices.value.slice(0,1):choices.value)
const keys=computed(()=>mode.value==='dissolve'&&open.value?tableKeys(props.layers[choices.value[0].index]?.rows??[]):[])
const selected=(i:number)=>props.selections[i]??[]
const sheet=(i:number)=>props.stack.find(s=>s.index===i)!
const area=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:3})
const problem=computed(()=>{
  if(mode.value==='buffer'&&!validDistance(distance.value))return '버퍼 거리는 0.1~50,000m로 입력하세요.'
  if(!single.value&&choices.value[0].index===choices.value[1].index)return '서로 다른 두 레이어를 선택하세요.'
  for(const {name,index,scope} of inputs.value){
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
  overlays.value=[]
  balance.value=undefined
  footprint.value=undefined
  message.value=''
}
function choose(next:Method){
  if(next!==mode.value){
    clear()
    mode.value=next
    open.value=true
  }else open.value=!open.value
}
function remove(i:number){
  overlays.value=overlays.value.filter((_,k)=>k!==i)
  if(!overlays.value.length)clear()
}
function zoomGroup(sheet:AnalysisSheet,index:number){
  sheet.selected=[index]
  sheet.shown=true
  if(sheet.transparency===100)sheet.transparency=0
  emit('extent',[sheet.rows[index]])
}
function show(data:Response){
  if('error' in data){message.value=data.error;return}
  const entries:[OverlayMode,Output][]=[]
  if('buffer' in data){
    footprint.value={source:data.sourceArea,ring:data.ring.area,full:data.buffer.area}
    entries.push(['ring',data.ring],['buffer',data.buffer])
  }else if('dissolve' in data){
    entries.push(['dissolve',data.dissolve])
  }else if('intersection' in data){
    entries.push(['intersection',data.intersection])
    if(!data.intersection.map.length)message.value='겹치는 면이 없습니다. 점과 선으로만 닿는 경계는 제외합니다.'
  }else{
    balance.value={
      source:'A '+data.checked.toLocaleString()+'건 · '+area.format(data.inputArea)+' m²',
      inside:data.clip.area,outside:data.difference.area,percent:data.clip.area/data.inputArea*100
    }
    if(!data.clip.map.length)message.value='B 안에 겹치는 면이 없습니다.'
    if(!data.difference.map.length)message.value='B 밖에 남는 면이 없습니다.'
    entries.push(['clip',data.clip],['difference',data.difference])
    if(mode.value==='difference')entries.reverse()
  }
  const visible=entries.filter(([,v])=>v.map.length)
  const sheets=visible.map(([key,{map,layer,area}],i)=>({
    index:maxLayers+i,rows:markRaw(map),color:colors[key],shown:key!=='buffer',transparency:0,
    mode:key,title:overlayNames[key]+' 결과',layer:markRaw(layer),area
  }))
  overlays.value=sheets
  if(sheets.length)emit('extent',sheets.flatMap(s=>s.rows))
}
onBeforeUnmount(stop)
watch(()=>props.layers,()=>{
  clear()
  field.value=-1
  if(props.layers.length===1&&!single.value){
    mode.value='dissolve'
    open.value=false
  }
  if(choices.value.some(c=>!props.layers[c.index]))choices.value.forEach((c,i)=>c.index=i)
})
watch(()=>choices.value[0].index,()=>field.value=-1)
watch([field,distance,merge],clear)
watch(choices,clear,{deep:true})
watch(()=>props.selections,(now,before)=>{
  if(inputs.value.some(c=>c.scope==='selected'&&now[c.index]!==before[c.index]))clear()
})
function calculate(){
  if(props.busy||problem.value||running.value)return
  clear()
  const [a,b]=inputs.value.map(({index,scope})=>({
    layer:props.layers[index],ids:scope==='selected'?[...selected(index)]:undefined
  }))
  let task:Task
  if(mode.value==='buffer'){
    if(!validDistance(distance.value))return
    task={action:'buffer',a,distance:distance.value,merge:merge.value}
  }else if(mode.value==='dissolve')task={action:'dissolve',a,field:field.value<0?null:keys.value[field.value]}
  else task={action:'overlay',split:mode.value!=='intersection',a,b}
  const failed=()=>{stop();message.value='면 분석에 실패했습니다. 경계와 좌표계를 확인하세요.'}
  try{
    const job=new Worker(new URL('./snap.worker.ts',import.meta.url),{type:'module'})
    worker=job
    running.value=true
    job.onmessage=({data}:MessageEvent<Response>)=>{
      if(job!==worker)return
      stop()
      show(data)
    }
    job.onerror=()=>{if(worker===job)failed()}
    deadline=window.setTimeout(()=>{stop();message.value='60초가 지나 중단했습니다. 선택 범위를 줄여 주세요.'},webBudget.timeout)
    job.postMessage(task)
  }catch{failed()}
}
</script>

<template>
  <section class="cross" :aria-label="titles[mode]">
    <h2>면 분석</h2>
    <div class="methods" role="group" aria-label="분석 도구">
      <button v-for="key in methods" :key="key" :aria-label="titles[key]" :aria-expanded="open&&mode===key"
        :style="{'--tint':colors[key]}" @click="choose(key)">
        <Combine v-if="key==='dissolve'"/>
        <Radius v-else-if="key==='buffer'"/>
        <svg v-else viewBox="0 0 44 28" aria-hidden="true">
          <path :d="key==='difference'?'M2 2H28V9H16V19H2Z':'M16 9H28V19H16Z'" fill="var(--tint)"/>
          <path v-if="key==='intersection'" d="M22 9V19" stroke="var(--paper)" stroke-width="2"/>
          <path d="M2 2H28V19H2Z M16 9H42V26H16Z" fill="none" stroke="currentColor" stroke-width="1.5"/>
        </svg>
        {{overlayNames[key]}}
      </button>
    </div>
    <div v-if="open" class="inputs">
      <p>{{help[mode]}} <template v-if="!single">{{mode==='intersection'?'서로 다른 쌍의 중복 면적은 각각 더합니다.':'겹치는 B는 한 번만 세고 안팎 결과를 함께 만듭니다.'}}</template></p>
      <div v-for="c in inputs" :key="c.name" class="operand">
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
      <template v-if="mode==='buffer'">
        <label class="group-field">버퍼 거리(m)
          <input type="number" inputmode="decimal" aria-label="버퍼 거리(m)" :min="bufferSpec.min"
            :max="bufferSpec.max" step="any" v-model.number="distance">
        </label>
        <div class="presets" role="group" aria-label="자주 쓰는 거리">
          <button v-for="m in [10,50,100,500]" :key="m" :aria-pressed="distance===m" @click="distance=m">{{m}} m</button>
        </div>
        <div class="presets" role="group" aria-label="버퍼 계산 방식">
          <button :aria-pressed="merge" @click="merge=true">하나로 합치기</button>
          <button :aria-pressed="!merge" @click="merge=false">필지별</button>
        </div>
        <p>{{merge?'겹치는 면적은 한 번만 셉니다.':'각 필지에서 따로 계산해 겹치는 부분도 여러 번 셉니다.'}} 둥근 모서리는 90도당 {{bufferSpec.segments}}개 선분으로 그립니다.</p>
      </template>
      <template v-if="mode==='dissolve'">
        <label class="group-field">기준 열
          <select v-model.number="field" aria-label="디졸브 기준 열">
            <option :value="-1">전체를 한 그룹으로</option>
            <option v-for="(k,i) in keys.slice(0,256)" :key="k" :value="i">{{k||'(이름 없는 열)'}}</option>
          </select>
        </label>
        <p v-if="keys.length>256">속성표의 처음 256개 열을 표시합니다.</p>
        <p v-if="field>=0">빈칸과 누락값은 한 그룹입니다. 선택한 열의 값은 결과 파일에 포함됩니다.</p>
      </template>
      <p v-if="problem" role="status">{{problem}}</p>
      <p v-else>EPSG:5186 기준 · 표를 닫아도 선택은 유지됩니다.</p>
      <button v-if="running" class="primary" @click="clear">{{overlayNames[mode]}} 계산 중 · 취소</button>
      <button v-else class="primary" :disabled="!!problem||busy" @click="calculate"><Blend/>{{overlayNames[mode]}} 계산</button>
      <p role="status" v-if="message">{{message}}</p>
    </div>
    <div v-if="footprint" class="balance" role="status">
      <strong>{{merge?'합친 범위':'필지별 합계'}} · {{distance}} m</strong>
      <span>버퍼 {{area.format(footprint.full)}} m²</span>
      <div class="bar" aria-hidden="true" :style="{background:colors.ring}">
        <i :style="{background:colors.buffer,width:footprint.source/footprint.full*100+'%'}"/>
      </div>
      <b :style="{color:colors.buffer}">원본 {{area.format(footprint.source)}} m²</b>
      <b :style="{color:colors.ring}">바깥 띠 {{area.format(footprint.ring)}} m²</b>
      <p>{{merge?'바깥 띠에서 입력한 원본 전체를 뺐습니다.':'각 띠에서 해당 필지만 뺐습니다. 다른 필지 안까지 포함될 수 있습니다.'}}</p>
    </div>
    <div v-if="balance" class="balance" role="status">
      <strong>{{balance.source}}</strong><span>행별 면적 일치</span>
      <div class="bar" aria-hidden="true" :style="{background:colors.difference}">
        <i :style="{background:colors.clip,width:balance.percent+'%'}"/>
      </div>
      <b :style="{color:colors.clip}">안쪽 {{area.format(balance.inside)}} m²</b>
      <b :style="{color:colors.difference}">바깥 {{area.format(balance.outside)}} m²</b>
      <p>A 행 번호와 원래 면적, 결과 면적을 저장합니다.</p>
    </div>
    <section v-for="(sheet,i) in overlays" :key="sheet.index" class="answer"
      :aria-label="sheet.title">
      <div class="heading">
        <button title="지도 표시 전환" :aria-label="sheet.title+' 표시'" :aria-pressed="sheet.shown" @click="sheet.shown=!sheet.shown">
          <Eye v-if="sheet.shown"/><EyeOff v-else/>
        </button>
        <i :style="{backgroundColor:sheet.color}"/><strong>{{sheet.title}}</strong>
        <button title="결과 확대" :aria-label="sheet.title+' 확대'" @click="sheet.selected=undefined;emit('fit',sheet)"><ScanSearch/></button>
        <button title="결과 삭제" :aria-label="sheet.title+' 삭제'" @click="remove(i)"><X/></button>
      </div>
      <strong role="status">{{sheet.rows.length.toLocaleString()}}건 · {{sheet.area<.001?'0.001 미만':area.format(sheet.area)}} m²</strong>
      <label class="opacity">투명도<input type="range" min="0" max="100" v-model.number="sheet.transparency" :aria-label="sheet.title+' 투명도'">
        <span>{{sheet.transparency}}%</span>
      </label>
      <p v-if="!balance&&!single">두 원본의 행 번호와 교차 면적을 저장합니다.</p>
      <button :disabled="busy" @click="emit('save',sheet.layer,sheet.mode)"><Download/>{{sheet.title}} GeoPackage</button>
      <DissolveGroups v-if="sheet.mode==='dissolve'" :rows="sheet.layer.rows!" :active="sheet.selected?.[0]" @zoom="zoomGroup(sheet,$event)"/>
    </section>
  </section>
</template>

<style scoped>
.cross{border-block:1px solid var(--edge);margin-bottom:16px}
.cross h2{font-size:15px;margin:12px 0 8px}
.methods{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:4px;margin-bottom:8px}
.methods button{grid-column:span 2;flex-direction:column;gap:4px;font-size:13px;padding:8px 0;min-width:0}
.methods button:nth-last-child(-n+2){grid-column:span 3;flex-direction:row;gap:8px;font-size:14px}
.presets{display:flex;gap:4px}
.presets button{flex:1;min-width:0;padding:8px 0;font-size:13px}
.presets [aria-pressed=true]{background:var(--selected);color:var(--action);border-color:var(--action)}
.group-field input{flex:1;margin:0;min-width:0;width:0;font:14px var(--number);text-align:right}
.group-field{display:flex;align-items:center;gap:8px;font-size:14px}
.group-field select{flex:1;width:0;margin:0;font-size:14px}
.methods button[aria-expanded=true]{border-color:var(--action);background:var(--selected);color:var(--action)}
.methods svg{width:36px;height:24px}
.balance{display:flex;flex-wrap:wrap;justify-content:space-between;gap:4px;padding:12px 0;font-size:13px;border-top:1px solid var(--edge)}
.balance span{color:var(--action)}
.balance .bar{width:100%;height:8px;border-radius:2px;overflow:hidden;margin-block:4px}
.bar i{display:block;height:100%}
.balance b{overflow-wrap:anywhere}
.balance p{margin-top:4px}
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

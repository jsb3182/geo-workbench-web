<script setup lang="ts">
import {computed,markRaw,onBeforeUnmount,ref,shallowRef,watch} from 'vue'
import {Blend,Combine,ChartColumn,Radius,Download,Eye,EyeOff,ScanSearch,X} from 'lucide-vue-next'
import type {Feature} from 'geojson'
import {groupColors,originalFace,parcelPackage,type BandSelection,type ParcelHighlight} from './bandSelection'
import BandTable from './BandTable.vue'
import {parseDistances,bandColors,type BandStats} from './distanceBands'
import ImpactFilter from './ImpactFilter.vue'
import {impactFilter,filterSheet} from './impactFilter'
import ImpactTable from './ImpactTable.vue'
import SnapOperand from './SnapOperand.vue'
import DissolveGroups from './DissolveGroups.vue'
import {tableKeys,maxLayers,bufferSpec,validDistance,overlayNames,type OverlayMode,webBudget,type Layer,type Task} from './snap'
import type {Sheet,AnalysisSheet} from './snapLayers'

const props=defineProps<{layers:Layer[],stack:Sheet[],selections:Record<number,number[]>,busy:boolean}>()
const emit=defineEmits<{fit:[sheet:Sheet],extent:[rows:Feature[]],closeTable:[],table:[sheet:Sheet,row?:number],save:[layer:Layer,mode:OverlayMode],report:[task:Extract<Task,{action:'impactExcel'|'bandExcel'|'comparisonExcel'|'groupPackage'|'parcelExport'}>]}>()
const overlays=defineModel<AnalysisSheet[]>({required:true})
type Method=Exclude<OverlayMode,'ring'|'covered'|'partial'>
const mode=ref<Method>(props.layers.length===1?'dissolve':'intersection')
const methods=computed<Method[]>(()=>props.layers.length===1?['dissolve','buffer']:['intersection','clip','difference','dissolve','buffer','bands'])
const single=computed(()=>mode.value==='dissolve'||mode.value==='buffer')
const distance=ref<number|''>(50),merge=ref(true)
const distances=ref('50, 100, 200')
const edges=computed(()=>parseDistances(distances.value))
const stats=shallowRef<BandStats>()
const footprint=ref<{source:number,ring:number,full:number}>()
const field=ref(-1)
const titles={intersection:'교차 영역 추출',clip:'잘라내기',difference:'차집합',dissolve:'디졸브',buffer:'버퍼',bands:'거리 구간별 필지 통계'}
const colors={intersection:'#8625ac',clip:'#006d67',difference:'#ae3970',dissolve:'#156344',buffer:'#1761af',ring:'#ab4909',covered:'#00645b',partial:'#992567',bands:bandColors[0]}
const help={
  bands:'A는 사업 구역, B는 필지입니다. A를 합쳐 원본을 뺀 뒤 바깥 거리별로 B의 교차 면적을 비교합니다.',
  buffer:'필지에서 지정한 거리까지 넓힌 범위와 원본을 뺀 바깥 띠를 만듭니다.',
  dissolve:'같은 값의 면을 합치고 그룹 안의 중복 면적을 뺍니다.',
  intersection:'A와 B가 겹치는 부분을 면 쌍별로 만듭니다.',
  clip:'A 중 B 안에 들어가는 부분을 남깁니다.',
  difference:'A에서 B와 겹치는 부분을 뺍니다.'
}
const open=ref(false),running=ref<''|'analysis'|'impacts'>(''),message=ref('')
type Output={layer:Layer,area:number,map:Feature[]}
type Response={error:string}|{bands:Output,stats:BandStats}|{covered:Output,partial:Output,checked:number,overlap:number}|{buffer:Output,ring:Output,sourceArea:number}|{intersection:Output}|{dissolve:Output}|{clip:Output,difference:Output,checked:number,inputArea:number}
const balance=ref<{source:string,inside:number,outside:number,percent:number}>()
const choices=ref([{name:'A',index:0,scope:'all'},{name:'B',index:1,scope:'all'}])
const target=ref({name:'대상',index:1,scope:'all'})
const zones=['ring','buffer'] as const
const zone=ref<typeof zones[number]>('ring')
const originals=shallowRef<{checked:number,sheets:AnalysisSheet[]}>()
const minArea=ref(''),minRatio=ref(''),any=ref(false)
const criteria=computed(()=>impactFilter(minArea.value,minRatio.value,any.value))
const impactError=ref('')
const isImpact=(s:AnalysisSheet)=>s.mode==='covered'||s.mode==='partial'
const impact=computed(()=>{
  if(!originals.value)return
  const {checked,sheets}=originals.value
  const results=overlays.value.filter(isImpact)
  const rows=results.flatMap(s=>s.layer.rows!)
  return {
    checked,total:sheets.reduce((n,s)=>n+s.rows.length,0),rows,
    covered:results.find(s=>s.mode==='covered')?.rows.length??0,
    partial:results.find(s=>s.mode==='partial')?.rows.length??0,
    overlap:rows.reduce((n,r)=>n+Number(r.values.overlap_m2),0)
  }
})
watch(criteria,({filter})=>{
  if(!originals.value)return
  const matches:AnalysisSheet[]=[]
  for(const sheet of originals.value.sheets){
    // 한 분류가 잠시 0건이 되어도 숨김과 투명도를 유지한다.
    const current=overlays.value.find(s=>s.index===sheet.index)
    if(current){
      sheet.shown=current.shown
      sheet.transparency=current.transparency
    }
    if(!filter)continue
    const result=filterSheet(sheet,filter)
    if(result){
      markRaw(result.rows)
      markRaw(result.layer)
      matches.push(result)
    }
  }
  overlays.value=[...matches,...overlays.value.filter(s=>!isImpact(s))]
})
function saveExcel(){
  const filter=criteria.value.filter,rows=impact.value?.rows
  if(!props.busy&&filter&&rows?.length)emit('report',{action:'impactExcel',rows,filter,merge:merge.value})
}
const region=computed(()=>overlays.value.find(s=>s.mode===zone.value))
const inputs=computed(()=>single.value?choices.value.slice(0,1):choices.value)
const keys=computed(()=>mode.value==='dissolve'&&open.value?tableKeys(props.layers[choices.value[0].index]?.rows??[]):[])
const selected=(i:number)=>props.selections[i]??[]
const sheet=(i:number)=>props.stack.find(s=>s.index===i)!
const area=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:3})
const problem=computed(()=>{
  if(mode.value==='bands'&&!edges.value)return '0.1~50,000m 범위에서 중복 없이 작은 거리부터 2~5개 입력하세요.'
  if(mode.value==='buffer'&&!validDistance(distance.value))return '버퍼 거리는 0.1~50,000m로 입력하세요.'
  if(!single.value&&choices.value[0].index===choices.value[1].index)return '서로 다른 두 레이어를 선택하세요.'
  return inputProblem(inputs.value)
})
function inputProblem(items:typeof choices.value){
  for(const {name,index,scope} of items){
    if(!props.layers[index]?.crs||!sheet(index)?.rows.length)return name+' 레이어의 좌표계를 확인하세요.'
    if(props.layers[index].xyOnly===false)return name+' 레이어는 2차원 면으로 변환해 주세요.'
    if(scope==='selected'&&!selected(index).length)return name+' 속성표에서 면을 선택하거나 전체 면으로 바꾸세요.'
  }
  return ''
}
const targetProblem=computed(()=>inputProblem([target.value]))
// 검수 중인 스냅의 보정 이력과 독립적으로 중단할 수 있게 한다.
let worker:Worker|undefined,deadline:number|undefined
function stop(){
  window.clearTimeout(deadline)
  worker?.terminate()
  worker=undefined
  running.value=''
}
function clearImpacts(){
  if(running.value==='impacts')stop()
  originals.value=undefined
  minArea.value=''
  minRatio.value=''
  any.value=false
  impactError.value=''
  if(overlays.value.some(isImpact))overlays.value=overlays.value.filter(s=>!isImpact(s))
}
function clear(){
  stop()
  clearImpacts()
  overlays.value=[]
  balance.value=undefined
  footprint.value=undefined
  stats.value=undefined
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
  const removed=overlays.value[i]
  overlays.value=overlays.value.filter((_,k)=>k!==i)
  if(removed.mode===zone.value){
    clearImpacts()
    zone.value=removed.mode==='ring'?'buffer':'ring'
    if(region.value)region.value.shown=true
  }
  if(isImpact(removed)&&originals.value){
    const sheets=originals.value.sheets.filter(s=>s.index!==removed.index)
    originals.value=sheets.length?{...originals.value,sheets}:undefined
  }
  if(!overlays.value.length)clear()
}
function highlightParcels(result:AnalysisSheet,pick?:ParcelHighlight){
  result.parcelFocus=undefined
  if(!pick)return
  result.selected=undefined
  emit('closeTable')
  if(!pick.count)return
  const index=choices.value[1].index,target=sheet(index)
  const faces=(group:BandSelection)=>group.rows.map(r=>originalFace(props.layers[index].rows,r.row))
  const outlines='groups' in pick?pick.groups.filter(g=>g.count).map(g=>({ids:faces(g),color:groupColors[g.slot]})):undefined
  const ids='rows' in pick?faces(pick):outlines!.flatMap(g=>g.ids)
  result.parcelFocus=markRaw({index,ids,outlines})
  target.shown=true
  if(target.transparency===100)target.transparency=20
  emit('extent',ids.map(i=>target.rows[i]))
}
function openParcel(row:number){
  emit('table',sheet(choices.value[1].index),row)
}
function saveMatch(pick:BandSelection,format:'gpkg'|'xlsx'){
  if(props.busy)return
  if(format==='xlsx')emit('report',{action:'parcelExport',format,pick})
  else emit('report',{action:'parcelExport',format,layer:parcelPackage(pick,props.layers[choices.value[1].index])})
}
function zoomGroup(sheet:AnalysisSheet,index:number){
  for(const s of overlays.value)s.selected=undefined
  if(!sheet.parcelFocus)sheet.selected=[index]
  sheet.shown=true
  if(sheet.transparency===100)sheet.transparency=0
  emit('extent',[sheet.rows[index]])
}
function show(data:Exclude<Response,{error:string}>){
  const entries:[OverlayMode,Output][]=[]
  const comparing='covered' in data
  if(comparing){
    entries.push(['covered',data.covered],['partial',data.partial])
  }else if('bands' in data){
    stats.value=data.stats
    entries.push(['bands',data.bands])
  }else if('buffer' in data){
    zone.value='ring'
    target.value={name:'대상',index:choices.value[0].index===0?1:0,scope:'all'}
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
    index:maxLayers+(comparing?2:0)+i,rows:markRaw(map),color:colors[key],palette:key==='bands'?bandColors:undefined,shown:key!=='buffer',transparency:0,
    mode:key,title:overlayNames[key]+' 결과',layer:markRaw(layer),area
  }))
  if(comparing)originals.value={checked:data.checked,sheets}
  overlays.value=comparing?[...sheets,...overlays.value]:sheets
  if(sheets.length)emit('extent',sheets.flatMap(s=>s.rows))
}
onBeforeUnmount(stop)
watch(()=>props.layers,(now,before)=>{
  if(footprint.value&&now.length>before.length&&before.every((layer,i)=>layer===now[i]))return
  clear()
  field.value=-1
  if(props.layers.length===1&&!single.value){
    mode.value='dissolve'
    open.value=false
  }
  if(choices.value.some(c=>!props.layers[c.index]))choices.value.forEach((c,i)=>c.index=i)
})
watch(()=>choices.value[0].index,()=>field.value=-1)
watch([field,distance,merge,distances],clear)
watch(choices,clear,{deep:true})
watch(target,clearImpacts,{deep:true})
watch(zone,()=>{
  clearImpacts()
  for(const s of overlays.value)if(s.mode==='ring'||s.mode==='buffer')s.shown=s.mode===zone.value
})
watch(()=>props.selections,(now,before)=>{
  if(inputs.value.some(c=>c.scope==='selected'&&now[c.index]!==before[c.index]))clear()
  else if(target.value.scope==='selected'&&now[target.value.index]!==before[target.value.index])clearImpacts()
})
function input({index,scope}:typeof target.value){
  return {layer:props.layers[index],ids:scope==='selected'?[...selected(index)]:undefined}
}
function findParcels(){
  if(props.busy||running.value||!region.value||targetProblem.value||target.value.index===choices.value[0].index)return
  clearImpacts()
  run({action:'impacts',region:region.value.layer,target:input(target.value)})
}
function calculate(){
  if(props.busy||problem.value||running.value)return
  clear()
  const [a,b]=inputs.value.map(input)
  let task:Task
  if(mode.value==='bands'){
    if(!edges.value)return
    task={action:'bands',a,b,edges:edges.value}
  }else if(mode.value==='buffer'){
    if(!validDistance(distance.value))return
    task={action:'buffer',a,distance:distance.value,merge:merge.value}
  }else if(mode.value==='dissolve')task={action:'dissolve',a,field:field.value<0?null:keys.value[field.value]}
  else task={action:'overlay',split:mode.value!=='intersection',a,b}
  run(task)
}
function run(task:Task){
  const comparing=task.action==='impacts'
  const error=comparing?impactError:message
  function failed(reason:string){stop();error.value=reason}
  const unexpected=()=>failed('면 분석에 실패했습니다. 경계와 좌표계를 확인하세요.')
  try{
    const job=new Worker(new URL('./snap.worker.ts',import.meta.url),{type:'module'})
    worker=job
    running.value=comparing?'impacts':'analysis'
    job.onmessage=({data}:MessageEvent<Response>)=>{
      if(job!==worker)return
      stop()
      if('error' in data)error.value=data.error
      else show(data)
    }
    job.onerror=()=>{if(worker===job)unexpected()}
    deadline=window.setTimeout(()=>failed('60초가 지나 중단했습니다. 선택 범위를 줄여 주세요.'),webBudget.timeout)
    job.postMessage(task)
  }catch{unexpected()}
}
</script>

<template>
  <section class="cross" :aria-label="titles[mode]">
    <h2>면 분석</h2>
    <div class="methods" role="group" aria-label="분석 도구">
      <button v-for="key in methods" :key="key" :aria-label="titles[key]" :aria-expanded="open&&mode===key"
        :style="{'--tint':colors[key]}" @click="choose(key)">
        <Combine v-if="key==='dissolve'"/>
        <ChartColumn v-else-if="key==='bands'"/>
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
      <p>{{help[mode]}} <template v-if="!single&&mode!=='bands'">{{mode==='intersection'?'서로 다른 쌍의 중복 면적은 각각 더합니다.':'겹치는 B는 한 번만 세고 안팎 결과를 함께 만듭니다.'}}</template></p>
      <SnapOperand v-for="(c,i) in inputs" :key="c.name" v-model="choices[i]" :layers="layers" :stack="stack"
        :selections="selections" @table="emit('table',$event)"/>
      <template v-if="mode==='bands'">
        <label class="distances">구간 끝 거리(m)
          <input v-model="distances" maxlength="100" aria-describedby="band-help" placeholder="50, 100, 200">
        </label>
        <p id="band-help">0m부터 시작합니다. 끝 거리 2~5개를 작은 값부터 쉼표로 구분하세요.</p>
      </template>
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
      <button v-if="running==='analysis'" class="primary" @click="clear">{{overlayNames[mode]}} 계산 중 · 취소</button>
      <button v-else class="primary" :disabled="!!problem||busy||!!running" @click="calculate"><Blend/>{{overlayNames[mode]}} 계산</button>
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
    <section v-if="footprint" class="inputs parcels" aria-label="영향권 필지">
      <h3>영향권 필지</h3>
      <p v-if="layers.length<2">필지 레이어를 추가하면 지금 계산한 범위와 비교할 수 있습니다.</p>
      <template v-else>
        <div class="presets" role="group" aria-label="영향권 선택">
          <button v-for="k in zones" :key="k" :disabled="!overlays.some(s=>s.mode===k)"
            :aria-pressed="zone===k" @click="zone=k">{{overlayNames[k]}} 영역</button>
        </div>
        <SnapOperand v-model="target" :layers="layers" :stack="stack" :selections="selections" :exclude="choices[0].index"
          @table="emit('table',$event)"/>
        <p v-if="targetProblem" role="status">{{targetProblem}}</p>
        <p v-else>겹친 영향권은 한 번만 셉니다. 점이나 선으로만 닿는 필지는 제외합니다.</p>
        <button v-if="running==='impacts'" class="primary" @click="clearImpacts">필지 분석 중 · 취소</button>
        <button v-else class="primary" :disabled="busy||!!targetProblem||!region" @click="findParcels"><ScanSearch/>영향권 필지 찾기</button>
        <p v-if="impactError" role="status">{{impactError}}</p>
        <ImpactFilter v-if="impact?.total" v-model:area="minArea" v-model:ratio="minRatio" v-model:any="any" :error="criteria.error"/>
        <div v-if="impact&&!criteria.error" class="counts" role="status">
          <strong>{{overlayNames[zone]}} 기준 · 검사 {{impact.checked.toLocaleString()}}건</strong>
          <p v-if="!impact.total">면적으로 겹치는 필지가 없습니다.</p>
          <template v-else>
            <strong>선별 {{impact.rows.length.toLocaleString()}} / {{impact.total.toLocaleString()}}건</strong>
            <b :style="{color:colors.covered}">완전 포함 {{impact.covered}}건</b>
            <b :style="{color:colors.partial}">부분 포함 {{impact.partial}}건</b>
            <p v-if="!impact.rows.length">조건에 맞는 필지가 없습니다. 기준을 낮추거나 초기화하세요.</p>
            <template v-else>
              <strong>교차 면적 합계 {{impact.overlap<.001?'0.001 미만':area.format(impact.overlap)}} m²</strong>
              <p>표의 행 번호로 필지를 확대합니다. 숨긴 결과도 합계와 엑셀에 포함됩니다.</p>
            </template>
          </template>
        </div>
        <button v-if="impact?.total" :disabled="busy||!impact.rows.length||!!criteria.error" @click="saveExcel">
          <Download/>선별 필지 엑셀 저장
        </button>
      </template>
    </section>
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
      <BandTable v-if="sheet.mode==='bands'&&stats" :stats="stats" :source="layers[choices[1].index].rows??[]" :active="sheet.selected?.[0]" :busy="busy"
        @highlight="highlightParcels(sheet,$event)" @open="openParcel($event)"
        @save-groups="emit('report',{action:'groupPackage',target:layers[choices[1].index],bands:sheet.layer,...$event})"
        @compare="emit('report',{action:'comparisonExcel',pick:$event})" @save-match="saveMatch" @zoom="zoomGroup(sheet,$event)" @save="emit('report',{action:'bandExcel',stats,grouping:$event})"/>
      <strong v-else role="status">{{sheet.rows.length.toLocaleString()}}건 · <template v-if="isImpact(sheet)">필지 전체 </template>{{sheet.area<.001?'0.001 미만':area.format(sheet.area)}} m²</strong>
      <ImpactTable v-if="isImpact(sheet)" :rows="sheet.layer.rows!" :active="sheet.selected?.[0]" @zoom="zoomGroup(sheet,$event)"/>
      <label class="opacity">투명도<input type="range" min="0" max="100" v-model.number="sheet.transparency" :aria-label="sheet.title+' 투명도'">
        <span>{{sheet.transparency}}%</span>
      </label>
      <p v-if="!balance&&!single&&sheet.mode!=='bands'">두 원본의 행 번호와 교차 면적을 저장합니다.</p>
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
.distances{font-size:14px;font-weight:600}
.distances input{display:block;width:100%;min-width:0;margin:8px 0 0;font:14px var(--number)}
.methods:has(> :nth-child(2):last-child) button{grid-column:span 3;flex-direction:row;gap:8px;font-size:14px}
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
.answer .heading button{padding:8px}
.parcels{border-top:1px solid var(--edge)}
.parcels h3{font-size:15px;margin:4px 0 0}
.counts{display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;font-size:13px}
.counts strong{width:100%}
.answer{border-top:1px solid var(--edge);gap:8px}
.answer .heading{gap:4px}
.answer i{width:12px;height:12px;border-radius:2px;margin-left:4px}
.answer .heading strong{flex:1}
.answer [aria-pressed=true]{color:var(--action)}
.answer>strong{font:600 16px var(--number);overflow-wrap:anywhere}
</style>

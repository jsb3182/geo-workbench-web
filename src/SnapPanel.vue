<script setup lang="ts">
import {computed,ref,shallowRef,onBeforeUnmount,nextTick} from 'vue'
import {FileUp,X,ScanLine,TriangleAlert,ChevronRight,Check,LocateFixed} from 'lucide-vue-next'
import {feature,shape} from './geo'
import type {Feature} from 'geojson'
import {codes,maxLayers,webLimit,webBudget,type Layer,type Preview,type Review,type Scope,type Task,type Index} from './snap'

const props=defineProps<{local:boolean,offline:boolean}>()
const emit=defineEmits<{draw:[rows:Feature[],zoom?:Feature],save:[record:{issues:number,sync:boolean,afterArea:number}]}>()
const layers=shallowRef<Layer[]>([])
const picker=ref<HTMLInputElement>(),results=ref<HTMLElement>(),alert=ref<HTMLElement>()
const scope=ref<Scope>('all'),sync=ref(false),example=ref(false)
const report=shallowRef<Review>(),preview=shallowRef<Preview>()
const error=ref(''),busy=ref(''),selected=ref(-1),filter=ref(-1),page=ref(0),drag=ref(false)
const pageSize=25
const available=computed(()=>props.local?Infinity:webLimit-[...new Set(layers.value.map(l=>l.source))].reduce((n,f)=>n+f.size,0))
const ready=computed(()=>layers.value.length>0&&layers.value.every(l=>!!l.crs)&&(scope.value!=='between'||layers.value.length>1))
const findings=computed(()=>(report.value?.findings||[]).map((f,i)=>({...f,i})).filter(f=>filter.value<0||[f.a.layer,f.b.layer].includes(filter.value)))
const visible=computed(()=>findings.value.slice(page.value*pageSize,(page.value+1)*pageSize))
function label(i:Index){
  const layer=example.value?undefined:layers.value[i.layer]
  return (layer?.name||'예제')+' '+(layer?.records?.[i.row]??(i.row+1)+'번')
}
const layerCount=(i:number)=>report.value?.findings.filter(f=>f.a.layer===i||f.b.layer===i).length||0
let worker:Worker|undefined,deadline:number|undefined
let current:Feature[]=[]
let zoomToError=false
function draw(rows:Feature[],zoom?:Feature){
  current=rows
  emit('draw',rows,zoom)
}
function restore(){emit('draw',current)}
function clearResult(){
  report.value=undefined;preview.value=undefined;selected.value=-1;filter.value=-1;page.value=0;error.value=''
  stop()
  draw([])
}
function stop(){
  window.clearTimeout(deadline)
  worker?.terminate();worker=undefined;busy.value=''
}
function cancel(){
  clearResult()
  example.value=false
}
onBeforeUnmount(stop)
function overview(){
  if(!report.value)return
  selected.value=-1;preview.value=undefined
  draw(report.value.overview.map(g=>feature(shape(g))))
}
function focusIssue(index:number,zoom=true){
  zoomToError=zoom
  send({action:'preview',index})
}
function changeFilter(){
  page.value=0
  if(visible.value.length)focusIssue(visible.value[0].i)
  else overview()
}
function receive({data}:MessageEvent<{layers?:Layer[],report?:Review,preview?:Preview,index?:number,error?:string,done?:number,total?:number}>){
  if(data.done!==undefined){busy.value=data.done+' / '+data.total+'개 면 검사 중';return}
  window.clearTimeout(deadline)
  busy.value=''
  if(data.error){error.value=data.error;nextTick(()=>alert.value?.scrollIntoView({block:'nearest'}));return}
  if(data.layers){
    const names=new Set(layers.value.map(l=>l.name))
    for(const l of data.layers){
      const base=l.name
      for(let i=2;names.has(l.name);i++)l.name=base+' ('+i+')'
      names.add(l.name)
    }
    layers.value=[...layers.value,...data.layers]
    cancel()
  }else if(data.report){
    report.value=data.report
    nextTick(()=>results.value?.scrollIntoView({block:'start'}))
    if(data.report.findings.length)focusIssue(0,false)
    else overview()
  }else if(data.preview&&data.index!==undefined){
    const d=data.preview
    selected.value=data.index;preview.value=d
    const rows=[feature(shape(d.reference),{status:'reference'}),feature(shape(d.before),{status:'before'}),feature(shape(d.after),{status:'after'})]
    draw(rows,zoomToError?feature(shape(d.focus)):undefined)
    if(!zoomToError)nextTick(()=>results.value?.scrollIntoView({block:'start'}))
  }
}
function send(task:Task){
  if(busy.value)return
  error.value=''
  busy.value=task.action==='read'?'파일 읽는 중':task.action==='preview'?'보정 계산 중':'경계 검사 중'
  function failed(){cancel();error.value='검수 모듈을 열 수 없습니다. 새로고침 후 다시 시도하세요.'}
  try{
    if(!worker){
      worker=new Worker(new URL('./snap.worker.ts',import.meta.url),{type:'module'})
      worker.onmessage=receive
      worker.onerror=failed
    }
    if(!props.local)deadline=window.setTimeout(()=>{
      cancel()
      error.value='검수 작업이 60초를 넘겨 중단했습니다. 영역 또는 레이어를 나눠 다시 시도하세요.'
    },webBudget.timeout)
    worker.postMessage(task)
  }catch{failed()}
}
function add(list:FileList|null){
  drag.value=false
  if(!list?.length||busy.value)return
  const files=Array.from(list)
  if(picker.value)picker.value.value=''
  const used=layers.value.reduce((n,l)=>({features:n.features+l.faces.length,vertices:n.vertices+(l.vertices??0)}),{features:0,vertices:0})
  send({action:'read',files,used,remaining:maxLayers-layers.value.length,available:available.value})
}
function remove(i?:number){
  layers.value=layers.value.filter((_,j)=>i!==undefined&&j!==i)
  if(layers.value.length<2&&scope.value==='between')scope.value='all'
  cancel()
}
function changeCrs(index:number,e:Event){
  const crs=(e.target as HTMLSelectElement).value
  layers.value=layers.value.map((l,i)=>i===index?{...l,crs}:l)
  cancel()
}
function inspect(){
  clearResult()
  const square=(a:number,b:number)=>({type:'Polygon' as const,coordinates:[[[a,599970],[b,599970],[b,600030],[a,600030],[a,599970]]]})
  const sample={name:'예제',crs:'5186',source:{size:0},faces:[square(199951,200000),square(200000.03,200049)]}
  send({action:'inspect',local:props.local,layers:example.value?[sample]:layers.value,scope:example.value?'all':scope.value,sync:sync.value})
}
function demo(){example.value=true;inspect()}
defineExpose({demo,restore})
</script>
<template>
  <section class="snap" aria-label="국소 스냅 검수">
    <div class="heading"><h1>국소 스냅 검수</h1><span class="counter" aria-label="레이어 수">{{layers.length}} / {{maxLayers}}</span></div>
    <button class="drop" :class="{drag}" :disabled="!!busy" @click="picker?.click()" @dragover.prevent="drag=true" @dragleave="drag=false" @drop.prevent="add($event.dataTransfer?.files||null)">
      <FileUp/><strong>레이어 추가</strong><span>GeoJSON, SHP, ZIP, GeoPackage</span>
    </button>
    <input hidden ref="picker" type="file" aria-label="경계 파일" multiple accept=".json,.geojson,.shp,.shx,.dbf,.prj,.qpj,.cpg,.sbn,.sbx,.qix,.xml,.zip,.gpkg" @change="add(picker?.files||null)">
    <p v-if="!layers.length&&!example" class="help">면 레이어를 최대 8개까지 선택하거나 끌어 놓으세요. .shp와 같은 이름의 .prj를 함께 선택하면 좌표계를 읽습니다.</p>
    <p class="help">파일은 브라우저에서만 처리합니다.{{local?'':' 압축 해제 후 합계 20MB, 면 2만 건, 정점 40만 개까지 지원합니다.'}}</p>
    <p ref="alert" role="alert" v-if="error">{{error}}</p>
    <div v-if="example" class="demo-note">
      경계 검수 예제 · 2개 면
      <button :disabled="!!busy" @click="cancel">내 레이어로 돌아가기</button>
    </div>
    <template v-else-if="layers.length">
      <div class="heading">
        <h2>검사 레이어</h2>
        <button class="link" :disabled="!!busy" @click="remove()">전체 삭제</button>
      </div>
      <div class="layer-list">
        <div class="layer" v-for="(l,i) in layers" :key="l.name">
          <div><strong :title="l.name">{{l.name}}</strong>
            <span>{{l.faces.length.toLocaleString()}}개 면</span>
            <select :aria-label="l.name+' 좌표계'" :value="l.crs" @change="changeCrs(i,$event)" :disabled="!!busy">
              <option value="" disabled>좌표계 선택</option>
              <option v-if="l.wkt" value="wkt">파일 좌표계</option>
              <option v-for="code in codes" :value="code">EPSG:{{code}}</option>
            </select>
          </div>
          <button :aria-label="l.name+' 삭제'" :disabled="!!busy" @click="remove(i)"><X/></button>
        </div>
      </div>
      <p class="help" v-if="layers.some(l=>!l.crs)">좌표계 정보가 없는 레이어의 좌표계 코드를 선택하세요.</p>
      <label>검사 범위<select v-model="scope" @change="clearResult" :disabled="!!busy">
        <option value="all">전체 면 비교</option>
        <option value="within">레이어별로 따로</option>
        <option value="between" :disabled="layers.length<2">서로 다른 레이어끼리</option>
      </select></label>
    </template>
    <label>보정 방식<select v-model="sync" @change="clearResult" :disabled="!!busy">
      <option :value="false">기준선 고정 스냅</option><option :value="true">공유 경계 동기화</option>
    </select></label>
    <div class="heading" v-if="busy"><span role="status">{{busy}}</span><button @click="cancel">취소</button></div>
    <button v-else class="primary" :disabled="!example&&!ready" @click="inspect"><ScanLine/>{{report?'다시 검사':'검사 시작'}}</button>
    <p class="help" v-if="!report">0.5m 이내의 이웃 면을 찾고 5cm 이내의 정점 보정을 미리 봅니다. 원본 파일은 유지됩니다.</p>
    <section ref="results" v-if="report" class="review" aria-label="검수 결과">
      <div class="heading"><h2 aria-live="polite">{{report.count}}개 면 검사 완료</h2><button class="link" :disabled="!!busy" @click="overview"><LocateFixed/>전체 보기</button></div>
      <p class="help">{{report.pairs}}쌍 비교 · 오류 {{report.findings.length}}건</p>
      <p v-if="!report.pairs">비교할 이웃 면이 없습니다.</p>
      <p v-else-if="!report.findings.length">발견된 오류가 없습니다.</p>
      <template v-if="report.findings.length">
        <select v-if="!example&&layers.length>1" v-model="filter" aria-label="결과 레이어" :disabled="!!busy" @change="changeFilter">
          <option :value="-1">모든 레이어 ({{report.findings.length}})</option>
          <option v-for="(l,i) in layers" :value="i">{{l.name}} ({{layerCount(i)}})</option>
        </select>
        <p v-if="!findings.length">이 레이어에 해당하는 오류가 없습니다.</p>
        <div class="issue-list">
          <button class="issue" v-for="f in visible" :key="f.i" :aria-pressed="selected===f.i" :disabled="!!busy" @click="focusIssue(f.i)">
            <TriangleAlert/><span>{{f.type}} {{f.type==='중첩'?f.area.toFixed(2)+' m²':f.type==='틈새'?f.distance.toFixed(3)+' m':''}}
              <small>{{label(f.a)}} / {{label(f.b)}}</small></span><ChevronRight/>
          </button>
        </div>
        <div v-if="findings.length>pageSize" class="heading">
          <button :disabled="!page" @click="page--">이전</button>{{page+1}} / {{Math.ceil(findings.length/pageSize)}}
          <button :disabled="(page+1)*pageSize>=findings.length" @click="page++">다음</button>
        </div>
        <template v-if="preview">
          <h2>선택한 경계 미리보기</h2>
          <p class="help">대상 {{label(report.findings[selected].a)}}<br>기준 {{label(report.findings[selected].b)}}</p>
          <dl><dt>보정 전</dt><dd>{{preview.beforeArea.toFixed(2)}} m²</dd><dt>보정 후</dt><dd>{{preview.afterArea.toFixed(2)}} m²</dd>
          <dt>정점 증감</dt><dd>{{preview.vertexDiff}}</dd><dt>경계 일치율</dt><dd>{{preview.matchPercent.toFixed(2)}}%</dd></dl>
          <p class="help">빨강은 보정 전, 초록은 보정 후 경계입니다.</p>
          <button v-if="!offline" @click="emit('save',{sync,issues:report.findings.length,afterArea:preview.afterArea})"><Check/>검수 기록 저장</button>
        </template>
      </template>
    </section>
  </section>
</template>

<script setup lang="ts">
import {requestLocal} from '../../api/local'
import {computed,onBeforeUnmount,onMounted,ref,toRaw,watch} from 'vue'
import type {Feature} from 'geojson'
import {sample,type XY} from '../../core/geo'
import {metrics,verifyIntent,type Intent} from './parcelAnalysis'

type Location={point:XY,title:string}
const props=defineProps<{
  query:string,plan:Intent,checked:boolean,layer?:WeakRef<Feature[]>|'sample',box:number[],sources:{name:string,features:Feature[]}[],
  anchor?:Location
  find:(name:string|undefined,signal:AbortSignal,purpose:string)=>Promise<Location>
}>()
const emit=defineEmits<{cancel:[],edit:[],done:[answer:string,location?:Location,layer?:WeakRef<Feature[]>|'sample']}>()
const choices=computed(()=>props.sources.filter(s=>s.features.some(f=>/^(Multi)?Polygon$/.test(f.geometry.type))))
const initial=props.layer&&props.layer!=='sample'?props.layer.deref():undefined
const selection=ref(props.layer&&props.layer!=='sample'?choices.value.findIndex(s=>toRaw(s.features)===initial):0)
const example=ref(props.layer==='sample'),local=ref(false),busy=ref(false)
const source=computed(()=>example.value?{name:'예제 필지',features:sample}:choices.value[selection.value])
// 엑셀 연결 결과가 앞에 추가되더라도 다른 레이어를 대신 선택하지 않는다.
watch(choices,(now,before)=>{
  const rows=before[selection.value]?.features
  if(rows)selection.value=now.findIndex(s=>toRaw(s.features)===toRaw(rows))
})
const fmt=(n:number)=>n.toLocaleString('ko-KR',{maximumFractionDigits:2})
const scope=computed(()=>{
  const p=props.plan
  if(p.scope==='all')return '레이어 전체'
  if(p.scope==='screen')return '현재 2D 화면에 닿는 면'
  const name=props.anchor?.title||p.place||(p.scope==='previous'?'직전 위치':'지도 중심')
  return name+' 반경 '+fmt(p.radius!)+' m · '+(p.relation==='within'?'전체 포함':'일부 교차 포함')
})
const limit=computed(()=>props.plan.min!==undefined?fmt(props.plan.min)+' m² 이상':
  props.plan.max!==undefined?fmt(props.plan.max)+' m² 이하':'면적 제한 없음')
let worker:Worker|undefined
const controller=new AbortController()
const heading=ref<HTMLElement>()
onMounted(()=>heading.value?.focus())
function stop(){
  controller.abort()
  worker?.terminate()
}
onBeforeUnmount(stop)
watch(()=>source.value?.features,()=>{if(busy.value){stop();emit('cancel')}})
async function run(){
  if(busy.value||!source.value)return
  const {plan,query}=props
  const {features,name}=source.value
  const bounds=[...props.box]
  const signal=controller.signal
  busy.value=true
  try{
    if(plan.scope==='screen'&&!bounds.length)throw Error('2D 화면으로 전환하고 다시 질문하세요.')
    // 실행 당시 범위를 고정한다. 좌표와 도형은 모델에 전달하지 않는다.
    let location=plan.radius&&!plan.place?await props.find(plan.scope==='previous'?'거기':'여기',signal,'필지 기준점'):undefined
    if(local.value){
      if(/\d+\.\d+/.test(query))throw Error('로컬 모델 확인에는 소수점 없는 정수 단위를 사용하세요.')
      const response=await requestLocal({path:'/spatial-intent',body:{question:query},signal}).catch(()=>null)
      if(!response?.ok)throw Error('로컬 모델이 응답하지 않거나 질문을 거절했습니다. 실행 상태와 질문을 확인하세요.')
      verifyIntent(plan,await response.json())
    }
    if(signal.aborted)return
    if(plan.place)location=props.anchor??await props.find(plan.place,signal,'필지 기준점')
    if(signal.aborted)return
    worker=new Worker(new URL('./parcelAnalysis.worker.ts',import.meta.url),{type:'module'})
    const engine=worker
    const data=await new Promise<{source:number,count:number,skipped:number,value:number|null}>((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('계산 시간이 초과됐습니다. 작업 범위를 줄이세요.')),30000)
      signal.addEventListener('abort',()=>{clearTimeout(timer);reject(Error('취소'))},{once:true})
      engine.onerror=()=>{clearTimeout(timer);reject(Error('면 자료를 계산하지 못했습니다.'))}
      engine.onmessage=({data})=>{clearTimeout(timer);data.error?reject(Error(data.error)):resolve(data)}
      engine.postMessage({plan:toRaw(plan),bounds,center:location?.point,
        rows:features.map(f=>({geometry:toRaw(f.geometry)}))})
    })
    if(signal.aborted)return
    const result=data.value===null?'조건에 맞는 필지가 없어 면적을 계산하지 않았습니다.':
      metrics[plan.metric]+' '+(plan.metric==='count'?fmt(data.value)+'개':'약 '+fmt(data.value)+' m²')
    const label=location&&plan.place?' · 기준점 '+location.title:''
    const excluded=data.skipped?' · 유효하지 않은 면 '+fmt(data.skipped)+'개 제외':''
    emit('done',result+'\n'+name+' '+fmt(data.source)+'개 중 '+fmt(data.count)+'개'+excluded+
      '\n'+scope.value+label+' · '+limit.value+'\nEPSG:5186 · 필지 전체 면적 기준, 중첩은 각각 계산'+
      (local.value?' · 이 PC의 Qwen 조건 일치':''),location,example.value?'sample':new WeakRef(toRaw(features)))
  }catch(e){
    if(e instanceof DOMException&&e.name==='AbortError'){
      busy.value=false
      heading.value?.focus()
      return
    }
    if(!signal.aborted)emit('done',e instanceof Error?e.message:'계산할 수 없습니다.')
  }finally{worker?.terminate()}
}
</script>

<template>
  <section class="review" aria-label="필지 분석 확인">
    <strong tabindex="-1" ref="heading">분석 조건 확인</strong>
    <p>{{query}}</p>
    <small v-if="checked">OpenMausBot 조건 일치 · 실행할 레이어와 범위를 확인하세요.</small>
    <small v-if="layer">직전 필지 분석의 조건을 이어 받았습니다. 범위와 원본 자료는 실행 시점을 기준으로 합니다.</small>
    <dl>
      <dt>범위</dt><dd>{{scope}}</dd>
      <dt>조건</dt><dd>{{limit}}</dd>
      <dt>계산</dt><dd>{{metrics[plan.metric]}}</dd>
    </dl>
    <label v-if="choices.length&&!example">대상 레이어
      <select v-model="selection" :disabled="busy">
        <option v-if="selection===-1" :value="-1" disabled>직전 레이어가 없습니다. 다시 선택하세요.</option>
        <option v-for="(item,i) in choices" :key="i" :value="i">{{i+1}}. {{item.name}}</option>
      </select>
    </label>
    <template v-else-if="!source">
      <p>먼저 필지를 검색하거나 스냅 검수에서 면 도면을 여세요. 예제는 가상 필지 3개입니다.</p>
      <button @click="example=true">예제 필지 사용</button>
    </template>
    <p v-else>예제 필지 3개 · 가상 자료</p>
    <small>선택한 레이어의 면만 셉니다. 경계에 걸쳐도 면적은 자르지 않습니다.</small>
    <small v-if="anchor">직전에 확정한 위치를 다시 검색하지 않고 사용합니다.</small>
    <small v-else-if="plan.place">내장 장소 외에는 실행 시 브이월드에서 검색합니다. 여러 곳이면 지도에서 기준점을 고르세요.</small>
    <label v-if="!layer&&!checked" class="agree"><input type="checkbox" v-model="local" :disabled="busy">이 PC의 Qwen으로 조건 대조</label>
    <small v-if="local">실행 시 질문만 127.0.0.1로 보냅니다. 이 PC에서 v0.5.0 모델이 실행 중이어야 합니다.</small>
    <div class="row"><button @click="emit('cancel')">취소</button><button v-if="!busy&&!layer" @click="emit('edit')">질문 수정</button><button class="primary" @click="run" :disabled="!source||busy">{{busy?'계산 중…':'분석 실행'}}</button></div>
  </section>
</template>

<style scoped src="../../design/components/chat/ParcelReview.css"></style>

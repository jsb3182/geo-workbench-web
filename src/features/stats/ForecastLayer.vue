<script setup lang="ts">
import {forecastSections,type Section} from '../../api/forecast'
import {ref,shallowRef,watch} from 'vue'
import {useVisibleRefresh} from './useVisibleRefresh'
import {useBatchAge} from './useBatchAge'
import {readSnapshot,batchTime,type Prediction} from '../../api/snapshot'
import type {Entry} from './statistics'
import {placeLookup} from '../../api/vworld'
import {feature} from '../../core/geo'
import type {Feature} from 'geojson'

const props=defineProps<{token:string}>()
const emit=defineEmits<{anchors:[rows:Entry[]],fit:[rows:Feature[]]}>()

type Speeds=Prediction
const sections=shallowRef<Section[]>([]),selected=ref(0),busy=ref(false),note=ref('')
const speeds=ref<Speeds>(),anchors=ref<Entry[]>([])
async function catalog(){
  busy.value=true
  note.value=''
  try{
    sections.value=await forecastSections()
  }catch{
    // 공식 구간표를 읽지 못해도 확인한 경부선 구간은 선택할 수 있다.
    sections.value=[['양재IC','안성IC'],['안성IC','목천IC'],['신탄진IC','대전IC']].map(([start,end],i)=>({id:i+1,name:'경부고속도로',start,end}))
    note.value='목록 연결 지연 · 경부선 3개 구간만 표시합니다.'
  }
  finally{busy.value=false}
}
void catalog()
const normalize=(s:string)=>s.replace(/\s/g,'').replace(/나들목/gi,'IC').replace(/분기점|JCT/gi,'JC').toUpperCase()
async function locate(token:string,label:string,index:number){
  const name=label.replace(/\([^)]*\)/g,'')
  const matches=(await placeLookup(token,name)).filter(m=>normalize(m.address)===normalize(name))
  if(matches.length!==1)return
  const p=matches[0]
  return {x:p.lon,y:p.lat,kind:'forecast',id:'forecast'+index,name:label} as Entry
}
watch([selected,()=>props.token],async([id,key],_,cleanup)=>{
  const section=sections.value.find(s=>s.id===id)
  note.value=''
  speeds.value=undefined
  anchors.value=[]
  emit('anchors',[])
  busy.value=false
  if(!section)return
  let stale=false
  cleanup(()=>{stale=true})
  busy.value=true
  try{
    const data=await readSnapshot<Speeds>('/map-layers?layer=forecast&section='+section.id)
    if(stale)return
    if(data.main===null&&data.detour===null){note.value='해당 시간의 예측이 없습니다.';return}
    speeds.value=data
    if(!key){note.value='실제 지도에서 구간 양 끝을 찾을 수 있습니다.';return}
    const rows=await Promise.all([section.start,section.end].map((s,i)=>locate(key,s,i).catch(()=>undefined)))
    if(stale)return
    anchors.value=rows.filter((r):r is Entry=>!!r).map(r=>({...r,detail:section.name+' · '+section.start+' → '+section.end+' · 본선 평균 '+speed(data.main)}))
    emit('anchors',anchors.value)
    if(anchors.value.length<2)note.value='이름이 유일하게 일치하는 지점만 표시합니다.'
  }catch{if(!stale)note.value='교통예측을 조회하지 못했습니다.'}
  finally{if(!stale)busy.value=false}
})
// 결과가 바뀌어도 구간 명칭을 다시 외부로 보내지 않는다.
const updateFailed=useVisibleRefresh(async()=>{
  const section=sections.value.find(s=>s.id===selected.value)
  const before=speeds.value
  if(!section||busy.value)return
  const data=await readSnapshot<Speeds>('/map-layers?layer=forecast&section='+section.id)
  if(selected.value!==section.id||busy.value||before!==speeds.value)return
  if(data.at===before?.at&&data.previous===before?.previous)return
  if(data.main===null&&data.detour===null){
    speeds.value=undefined
    note.value='해당 시간의 예측이 없습니다.'
    emit('anchors',[])
    return
  }
  speeds.value=data
  anchors.value=anchors.value.map(r=>({...r,detail:section.name+' · '+section.start+' → '+section.end+' · 본선 평균 '+speed(data.main)}))
  emit('anchors',anchors.value)
  note.value=anchors.value.length===2?'':anchors.value.length?'이름이 유일하게 일치하는 지점만 표시합니다.':'지점을 다시 확인하려면 구간을 직접 선택하세요.'
})
const age=useBatchAge()
function speed(value:number|null){return value===null?'자료 없음':value+' km/h'}
function fit(){emit('fit',anchors.value.map(p=>feature({type:'Point',coordinates:[p.x,p.y]})))}
</script>
<template>
  <div class="forecasts">
    <select v-if="sections.length" v-model.number="selected" aria-label="예측 구간">
      <option :value="0">예측 구간 선택</option>
      <option v-for="s in sections" :key="s.id" :value="s.id">{{s.name}} · {{s.start}} → {{s.end}}</option>
    </select>
    <p v-if="speeds">{{batchTime(speeds.at)}} 수집 (한국)<br>
      <strong v-if="speeds.previous">이전 예측 자료 · </strong>
      <strong v-if="age(speeds.at,'forecast')">{{age(speeds.at,'forecast')}}<br></strong>{{speeds.date.slice(4,6)}}월 {{speeds.date.slice(6)}}일 {{speeds.hour}}시 예측 기록<br>본선 {{speed(speeds.main)}} · 우회 {{speed(speeds.detour)}}</p>
    <small v-if="selected&&updateFailed" role="status">예측 자동 갱신 확인 실패</small>
    <p v-if="busy||note" role="status">{{busy?'예측 자료 조회 중…':note}}</p>
    <button v-if="!sections.length&&!busy" @click="catalog">다시 조회</button>
    <button v-if="anchors.length" @click="fit">예측 지점으로 이동</button>
    <small>최근 수집 때의 예측 기록입니다. 선택 시 구간 양 끝의 이름을 브이월드로 조회합니다. 지도에는 시작·종료 지점만 표시합니다.</small>
  </div>
</template>

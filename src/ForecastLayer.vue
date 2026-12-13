<script setup lang="ts">
import {ref,shallowRef,watch} from 'vue'
import {service} from './statSources'
import type {Entry} from './statistics'
import {placeLookup} from './vworld'
import {feature} from './geo'
import type {Feature} from 'geojson'

const props=defineProps<{token:string}>()
const emit=defineEmits<{anchors:[rows:Entry[]],fit:[rows:Feature[]]}>()
type Section={id:number,name:string,start:string,end:string}
type Speeds={main:number|null,detour:number|null,date:string,hour:string}
const sections=shallowRef<Section[]>([]),selected=ref(0),busy=ref(false),note=ref('')
const speeds=ref<Speeds>(),anchors=ref<Entry[]>([])
async function catalog(){
  busy.value=true
  note.value=''
  try{
    const [{readSheet},file]=await Promise.all([import('read-excel-file/browser'),service('sections')])
    const [, ...rows]=await readSheet(await file.blob())
    sections.value=rows.map(row=>({id:Number(row[0]),name:String(row[4]),start:String(row[5]),end:String(row[6])}))
      .filter(s=>Number.isInteger(s.id)&&s.id>0)
    if(!sections.value.length)throw Error()
  }catch{
    // 공식 구간표를 읽지 못해도 확인한 경부선 구간은 선택할 수 있다.
    sections.value=[['양재IC','안성IC'],['안성IC','목천IC'],['신탄진IC','대전IC']].map(([start,end],i)=>({id:i+1,name:'경부고속도로',start,end}))
    note.value='목록 연결 지연 · 경부선 3개 구간만 표시합니다.'
  }
  finally{busy.value=false}
}
void catalog()
const normalize=(s:string)=>s.replace(/\([^)]*\)|\s/g,'').replace(/나들목/gi,'IC').replace(/분기점|JCT/gi,'JC').toUpperCase()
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
  if(!section)return
  let stale=false
  cleanup(()=>{stale=true})
  busy.value=true
  try{
    const data:Speeds=await (await service('forecast&section='+section.id)).json()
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
function speed(value:number|null){return value===null?'자료 없음':value+' km/h'}
function fit(){emit('fit',anchors.value.map(p=>feature({type:'Point',coordinates:[p.x,p.y]})))}
</script>
<template>
  <div class="forecasts">
    <select v-if="sections.length" v-model.number="selected" aria-label="예측 구간">
      <option :value="0">예측 구간 선택</option>
      <option v-for="s in sections" :key="s.id" :value="s.id">{{s.name}} · {{s.start}} → {{s.end}}</option>
    </select>
    <p v-if="speeds">{{speeds.date.slice(4,6)}}월 {{speeds.date.slice(6)}}일 {{speeds.hour}}시 링크 평균<br>본선 {{speed(speeds.main)}} · 우회 {{speed(speeds.detour)}}</p>
    <p v-if="busy||note" role="status">{{busy?'예측 자료 조회 중…':note}}</p>
    <button v-if="!sections.length&&!busy" @click="catalog">다시 조회</button>
    <button v-if="anchors.length" @click="fit">예측 지점으로 이동</button>
    <small>다음 정시 기준 · 선택 시 구간 양 끝의 이름을 브이월드로 조회합니다. 지도에는 시작·종료 지점만 표시합니다.</small>
  </div>
</template>

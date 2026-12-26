<script setup lang="ts">
import {computed,reactive,ref,watch,shallowRef} from 'vue'
import {ChevronLeft,Layers3,Expand,LocateFixed,X,ExternalLink,Scan} from 'lucide-vue-next'
import type {Feature} from 'geojson'
import {feature} from '../../core/geo'
import {colors,palette,summarize,shade,ring,type Entry,type Filter,type Hit,type Kind} from './statistics'
import {useBatchAge} from './useBatchAge'
import {batchTime} from '../../api/snapshot'
import {useTraffic,useBuildings} from './statSources'
import ForecastLayer from './ForecastLayer.vue'

const props=defineProps<{box:number[],rows:Feature[],three:boolean,token:string,picked:string,requested?:{kind:Kind,report:(summary:string)=>void}}>()
const emit=defineEmits<{close:[],chat:[],hide:[],flat:[],wider:[],fit:[rows:Feature[]],draw:[rows:Feature[]],results:[visible:boolean],clear:[]}>()
const age=useBatchAge()
const initial=!!props.token&&!props.rows.length
const on=reactive({result:true,building:false,accident:initial,work:initial,block:initial,other:false,safe:false,camera:false,forecast:false})
const labels:Record<Kind,string>={result:'작업 결과',building:'건물',accident:'사고',work:'공사',block:'통제',other:'기타 돌발',safe:'주의운전',camera:'CCTV',forecast:'교통예측'}
const groups:{label:string,keys:Kind[]}[]=[
  {label:'지도 데이터',keys:['result','building']},
  {label:'국가교통정보센터',keys:['accident','work','block','other','safe','camera','forecast']}
]
const opacity=ref(65),grid=ref(true),radius=ref(500),mode=ref<Filter>('all')
// 채팅에서 선택한 범주를 먼저 적용한다. 기본 레이어가 함께 조회되지 않도록 자료 구독 앞에서 실행한다.
watch(()=>props.requested,request=>{
  if(!request)return
  for(const key of Object.keys(on) as Kind[])on[key]=key===request.kind
  grid.value=true
  mode.value='all'
},{immediate:true})
const forecasts=shallowRef<Entry[]>([])
const range=computed(()=>Math.max(10,Math.min(Number(radius.value)||10,50000)))
const {points,loading,time,errors,wide,outside,retry,previous,missingSource,checkFailed,active}=useTraffic(()=>props.box,on,()=>props.three)
const {buildings,buildingNote,waiting}=useBuildings(()=>props.box,()=>props.token,()=>on.building&&!props.three)
const stats=computed(()=>summarize(props.three?[]:props.box,on.result?props.rows:[],
  on.forecast&&props.token?[...points.value,...forecasts.value]:points.value,mode.value,range.value,buildings.value))
const peak=computed(()=>Math.max(1,...stats.value.cells.map(c=>c.count)))
const counts=computed(()=>{
  const result:Partial<Record<Kind,number>>={}
  const add=(k:Kind)=>result[k]=(result[k]||0)+1
  for(const h of stats.value.hits){
    if(h.kind==='block'){
      add('block')
      if(h.original)add(h.original)
    }else add(h.kind)
  }
  return result
})
const selected=ref(''),scroller=ref<HTMLElement>()
const chosen=computed(()=>stats.value.hits.find(h=>h.id===selected.value))
watch(()=>props.picked,id=>{selected.value=id;if(id)scroller.value?.scrollTo(0,0)})
watch(()=>props.rows,()=>{if(props.rows.length)on.result=true;selected.value=''})
watch(()=>on.forecast,enabled=>{if(!enabled)forecasts.value=[]})
function select(id:string){if(!id)emit('clear');selected.value=id;if(id)scroller.value?.scrollTo(0,0)}
function reset(){
  for(const k of Object.keys(on) as Kind[])on[k]=k==='result'
  grid.value=false
  mode.value='all'
  select('')
}
const busy=computed(()=>loading.value||waiting.value||props.box.length!==4)
const total=computed(()=>{
  if(stats.value.hits.length)return stats.value.hits.length.toLocaleString('ko-KR')
  if(notice.value)return '–'
  return '0'
})
const notice=computed(()=>{
  const partial=stats.value.hits.length?' · 일부 자료만 집계':''
  if(busy.value)return '레이어 조회 중'+partial
  if(errors.value.length)return errors.value.join(', ')+' 조회 실패'+partial
  if(outside.value)return '교통 자료 제공 범위 밖입니다.'+partial
  if(wide.value||buildingNote.value)return (buildingNote.value||'교통 자료는 지도를 더 확대하세요.')+partial
  if(stats.value.skipped)return '일부 도형을 제외했습니다.'+partial
  if(on.forecast&&!forecasts.value.length)return '예측 지점을 확인하세요.'+partial
  if(!Object.values(on).some(Boolean))return '집계할 레이어를 켜세요.'
  return ''
})
// 지도와 같은 집계값을 공유한다. 다른 레이어·필터가 섞이거나 실패하면 확정 건수를 남기지 않는다.
const reply=computed(()=>{
  const task=props.requested
  if(!task||props.three||busy.value)return ''
  if(mode.value!=='all'||!on[task.kind]||Object.values(on).filter(Boolean).length!==1)
    return '· 레이어 또는 범위가 바뀌어 집계를 보류했습니다.'
  const traffic=task.kind!=='building'&&task.kind!=='result'
  const suffix=traffic&&time.value?[
    'ITS '+batchTime(time.value)+' 수집 (한국 시간)',previous.value?'이전 자료 포함':'',
    age(time.value,'map'),checkFailed.value?'자동 갱신 확인 실패':''
  ].filter(Boolean).join(' · '):''
  const hold=notice.value||(traffic&&!time.value?'교통 수집 시각 확인 필요':'')
  const value=hold?'· 집계 보류 · '+hold:total.value+'건'
  const scope=task.kind==='result'?'작업 결과 · 예제 포함 가능':traffic?'저장된 교통 자료':'브이월드 건물'
  return [value+' · 통계지도에서 마지막으로 본 범위',suffix||scope].join('\n')
})
watch([()=>props.requested,reply],([task,text])=>{
  if(task&&text)task.report(text)
},{immediate:true,flush:'post'})
function countFor(k:Kind){
  if(!on[k]||props.three||k==='forecast'&&!forecasts.value.length)return '–'
  if(k==='building'&&waiting.value||k!=='building'&&k!=='result'&&k!=='forecast'&&loading.value)return '…'
  if(outside.value&&k!=='building'&&k!=='result'&&k!=='forecast')return '–'
  if(k==='building'&&buildingNote.value&&!buildings.value.length||(k==='camera'||k==='safe')&&wide.value)return '–'
  const source=k==='safe'?'주의운전':k==='camera'?'CCTV':['accident','work','block','other'].includes(k)?'사고·공사·통제':''
  if(errors.value.includes(source)&&missingSource(source))return '–'
  return (counts.value[k]||0).toLocaleString('ko-KR')
}
function km(distance:number){return distance<1000?Math.round(distance)+' m':(distance/1000).toFixed(2)+' km'}
function focus(h:Hit){
  emit('fit',[feature({type:'Point',coordinates:[h.x,h.y]})])
  if(innerWidth<720)emit('hide')
}
const paint=computed(()=>{
  const rows:Feature[]=[]
  if(props.three||props.box.length!==4)return rows
  if(grid.value)for(const cell of stats.value.cells)rows.push(feature(cell.geometry,{role:'cell',count:cell.count,color:shade(cell.count,peak.value),alpha:opacity.value/100}))
  if(mode.value!=='all')rows.push(ring(props.box,range.value))
  for(const h of stats.value.hits){
    const focus=selected.value===h.id,color=colors[h.kind]
    if(h.row&&(h.kind==='building'||mode.value!=='all')&&h.row.geometry.type!=='Point'){
      rows.push(feature(h.row.geometry,{role:'shape',id:h.id,color,alpha:focus?0.6:0.2}))
    }
    if((h.kind==='result'&&mode.value==='all'||h.kind==='building')&&!focus)continue
    rows.push(feature({type:'Point',coordinates:[h.x,h.y]},{role:'pin',id:h.id,color,focus}))
  }
  return rows
})
watch(paint,rows=>emit('draw',rows),{immediate:true})
watch(()=>on.result&&mode.value==='all',visible=>emit('results',visible),{immediate:true})
</script>
<template>
  <div class="stats-panel">
    <div class="panel-head">
      <button aria-label="작업 도구로 돌아가기" title="작업 도구로 돌아가기" @click="emit('close')"><ChevronLeft/></button>
      <h1>통계지도</h1>
      <button @click="reset">초기화</button>
      <button aria-label="지도만 보기" title="지도만 보기" @click="emit('hide')"><X/></button>
    </div>
    <div v-if="three" class="paused">
      <p>3D에서는 통계 표시가 일시 정지됩니다.</p>
      <button @click="emit('flat')">2D로 돌아가기</button>
    </div>
    <div v-else class="stats-body" ref="scroller">
      <div class="overview">
        <div class="tally"><Scan/>현재 화면 <strong data-total>{{total}}</strong>{{total==='–'?'':'건'}}
          <button @click="emit('wider')"><Expand/>넓게 보기</button>
        </div>
        <div v-if="notice" role="status">{{notice}}</div>
        <small v-if="time" class="stamp">교통 자료 기준 {{batchTime(time)}} (한국)</small>
        <strong v-if="age(time,'map')" class="delay">{{age(time,'map')}}</strong>
        <strong v-if="previous" class="delay">이전 자료 포함</strong>
        <button v-if="requested" class="chat-return" :disabled="!reply" @click="emit('chat')">집계 결과와 함께 채팅으로</button>
        <details v-if="box.length===4" class="extent"><summary>화면 이동 시 다시 집계 · BBOX</summary>
          서 {{box[0].toFixed(5)}} · 남 {{box[1].toFixed(5)}}<br>동 {{box[2].toFixed(5)}} · 북 {{box[3].toFixed(5)}}<br>경위도 기준 · EPSG:4326
        </details>
      </div>
      <section v-if="chosen" class="identified">
        <div class="subheading">{{labels[chosen.kind]}} · 중심에서 {{km(chosen.distance)}}<button aria-label="상세 닫기" @click="select('')"><X/></button></div>
        <strong>{{chosen.name}}</strong>
        <p v-if="chosen.detail">{{chosen.detail}}</p>
        <a v-if="chosen.url" :href="chosen.url" target="_blank" rel="noopener noreferrer">CCTV 영상 열기 <ExternalLink/></a>
        <button @click="focus(chosen)"><LocateFixed/>지점 확대</button>
      </section>
      <section class="tree">
        <h2><Layers3/>레이어</h2>
        <details v-for="group in groups" :key="group.label" open>
          <summary>{{group.label}}</summary>
          <label v-for="k in group.keys" :key="k" :data-layer="k">
            <input type="checkbox" v-model="on[k]" :aria-label="labels[k]">
            <i :style="{background:colors[k]}" :class="{area:k==='result'||k==='building'}"></i>
            {{labels[k]}}<output>{{countFor(k)}}</output>
          </label>
          <template v-if="group.keys[0]==='result'">
            <small v-if="token">건물을 켜면 화면 범위를 브이월드로 보냅니다.</small>
            <p v-if="buildingNote">{{buildingNote}}</p>
          </template>
          <template v-else>
            <p v-if="wide">주의운전과 CCTV는 4개 권역까지 조회합니다. 더 확대하세요.</p>
            <p v-if="errors.length" role="alert">{{errors.join(', ')}} 조회 실패{{previous?' · 이전 자료 유지':''}} <button @click="retry++">다시 조회</button></p>
            <small v-if="time">ITS 수집본 · 가장 이른 시각 (한국)<br>{{batchTime(time)}}<br>열린 지도에서 1분마다 변경을 확인합니다. <button class="renew" @click="retry++">수집본 다시 읽기</button></small>
            <small v-if="checkFailed&&active.length" role="status">자동 갱신 확인 실패 · 마지막 조회 결과를 유지합니다.</small>
            <small v-if="on.block">통제 문구가 있는 항목은 전체에서 한 번만 셉니다.</small>
            <ForecastLayer v-if="on.forecast" :token="token" @anchors="v=>forecasts=v" @fit="v=>emit('fit',v)"/>
          </template>
        </details>
        <p v-if="stats.skipped">계산할 수 없는 도형 {{stats.skipped}}개 제외</p>
      </section>
      <section class="analytics">
        <h2>공간분석</h2>
        <label class="grid-option"><input type="checkbox" v-model="grid" aria-label="밀집도 격자">밀집도 격자 <span>8 × 8</span></label>
        <div v-if="grid" class="ramp">
          <template v-if="stats.hits.length">
            <span>1건</span><div class="swatches" :style="{opacity:opacity/100}"><i v-for="c in peak===1?[palette[2]]:palette" :key="c" :style="{background:c}"></i></div><span>{{peak}}건</span>
          </template>
          <small v-else-if="total==='0'">켜진 레이어에 결과가 없으면 지도를 넓혀 보세요.</small>
          <label>불투명도<input aria-label="격자 불투명도" type="range" min="10" max="100" step="5" v-model.number="opacity">{{opacity}}%</label>
        </div>
        <label>분석 범위<select v-model="mode" aria-label="분석 범위"><option value="all">화면 전체</option><option value="intersect">중심 반경과 교차</option><option value="within">중심 반경에 전체 포함</option></select></label>
        <label v-if="mode!=='all'">버퍼 반경 (m)<input type="number" min="10" max="50000" v-model.number="radius" @change="radius=range"></label>
        <small>화면과 닿은 객체를 한 번씩 셉니다. 선과 면은 화면 안의 대표점이 속한 칸에 넣습니다.</small>
      </section>
      <section v-if="stats.hits.length" class="nearest">
        <h2>가까운 순서 <small>최대 10건</small></h2>
        <button v-for="h in stats.hits.slice(0,10)" :key="h.id" @click="select(h.id);focus(h)"><i :style="{background:colors[h.kind]}"></i><span>{{h.name}}</span>{{km(h.distance)}}</button>
      </section>
    </div>
  </div>
</template>
<style scoped src="../../design/components/stats/StatsPanel.css"></style>

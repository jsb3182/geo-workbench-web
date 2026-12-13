<script setup lang="ts">
import {computed,reactive,ref,watch,shallowRef} from 'vue'
import {ChevronLeft,Layers3,Expand,LocateFixed,X,ExternalLink,Scan} from 'lucide-vue-next'
import type {Feature} from 'geojson'
import {feature} from './geo'
import {colors,palette,summarize,shade,ring,type Entry,type Filter,type Hit,type Kind} from './statistics'
import {batchTime} from './snapshot'
import {useTraffic,useBuildings} from './statSources'
import ForecastLayer from './ForecastLayer.vue'

const props=defineProps<{box:number[],rows:Feature[],three:boolean,token:string,picked:string}>()
const emit=defineEmits<{close:[],hide:[],flat:[],wider:[],fit:[rows:Feature[]],draw:[rows:Feature[]],results:[visible:boolean],clear:[]}>()
const initial=!!props.token&&!props.rows.length
const on=reactive({result:true,building:false,accident:initial,work:initial,block:initial,other:false,safe:false,camera:false,forecast:false})
const labels:Record<Kind,string>={result:'작업 결과',building:'건물',accident:'사고',work:'공사',block:'통제',other:'기타 돌발',safe:'주의운전',camera:'CCTV',forecast:'교통예측'}
const groups:{label:string,keys:Kind[]}[]=[
  {label:'지도 데이터',keys:['result','building']},
  {label:'국가교통정보센터',keys:['accident','work','block','other','safe','camera','forecast']}
]
const opacity=ref(65),grid=ref(true),radius=ref(500),mode=ref<Filter>('all')
const forecasts=shallowRef<Entry[]>([])
const range=computed(()=>Math.max(10,Math.min(Number(radius.value)||10,50000)))
const {points,loading,time,errors,wide,retry,previous,missingSource}=useTraffic(()=>props.box,on,()=>props.three)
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
const missing=computed(()=>!!(errors.value.length||wide.value||buildingNote.value||stats.value.skipped))
const busy=computed(()=>loading.value||waiting.value)
function countFor(k:Kind){
  if(!on[k]||props.three||k==='forecast'&&!forecasts.value.length)return '–'
  if(k==='building'&&waiting.value||k!=='building'&&k!=='result'&&k!=='forecast'&&loading.value)return '…'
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
        <div class="tally"><Scan/>현재 화면 <strong data-total>{{stats.hits.length.toLocaleString('ko-KR')}}</strong>건
          <button @click="emit('wider')"><Expand/>넓게 보기</button>
        </div>
        <div v-if="busy||missing" role="status">{{busy?'레이어 조회 중 · 현재 집계':'일부 자료만 집계'}}</div>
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
            <small v-if="time">ITS 정기 수집 · 가장 이른 시각 (한국)<br>{{batchTime(time)}} {{previous?'· 이전 자료 포함':''}} <button class="renew" @click="retry++">수집본 다시 읽기</button></small>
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
          <small v-else>켜진 레이어에 결과가 없으면 지도를 넓혀 보세요.</small>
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
<style scoped>
.stats-panel{display:flex;flex:1;flex-direction:column;min-height:0;min-width:0;line-height:1.45}
.stats-body{overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;flex:1}
.panel-head,.tally,.subheading,h2,.grid-option,.tree label,.ramp,.ramp label,.nearest button{display:flex;gap:8px;align-items:center}
.panel-head{border-bottom:1px solid var(--edge);padding:4px 8px;gap:4px}
h1{flex:1;font-size:17px;margin:0}
h2{font-size:15px;margin:0 0 8px}
.panel-head button,.tally button,.subheading button{border:0;background:transparent;padding:4px;min-height:32px;font-size:13px}
.panel-head button:last-child,.panel-head button:first-child,.subheading button{width:32px}
.paused,.overview,section{padding:12px 16px}
.overview{background:var(--selected);font-size:13px;border-bottom:1px solid var(--edge)}
.tally{font-size:14px;font-weight:600;gap:4px}
.tally strong{font:700 23px/1.3 var(--number);color:var(--action);margin-left:4px;letter-spacing:-1px}
.tally button{margin-left:auto;color:var(--action);gap:4px}
.tally svg{width:16px}
details{margin:0;border:0;padding:0}
.extent{font-size:12px;margin-top:4px;color:var(--secondary)}
.extent summary{font-weight:500}
section+section{border-top:1px solid var(--edge)}
.tree summary{background:var(--surface);padding:4px 8px;font-size:13px;color:var(--secondary);margin-bottom:2px}
.tree details+details{margin-top:8px}
.tree label,.grid-option{cursor:pointer;min-height:32px;padding:4px 8px 4px 16px;font-weight:500}
.tree label:hover,.nearest button:hover{background:var(--selected)}
input[type=checkbox]{cursor:pointer;accent-color:var(--action);height:16px;width:16px;flex:none;margin:0 4px 0 0}
.tree i,.nearest i{height:10px;width:10px;border-radius:50%;flex:none}
.tree i.area{border-radius:1px;opacity:.8}
output{background:none;padding:0;margin:0 0 0 auto;color:var(--secondary)}
small,:deep(.forecasts small){color:var(--secondary);font-size:12px;font-weight:400;display:block;line-height:1.5;margin-top:4px}
.tree small{padding-left:8px}
.renew{min-height:24px;padding:0 4px;font-size:12px;color:var(--action)}
p,:deep(.forecasts p){font-size:13px;margin:8px 0}
.identified{border-bottom:1px solid var(--edge);background:var(--surface)}
.subheading{justify-content:space-between;font-size:13px;color:var(--secondary)}
.identified strong,.identified a{display:block;margin-bottom:8px}
.identified a svg{width:14px;vertical-align:middle}
.grid-option{padding-left:0;font-weight:600}
.grid-option span,.nearest small{margin-left:auto;color:var(--secondary);font-size:12px}
.ramp{flex-wrap:wrap;font-size:12px;color:var(--secondary);padding-bottom:8px}
.ramp label{width:100%;white-space:nowrap}
.ramp input{margin:0;padding:0;min-height:24px;flex:1;accent-color:var(--action)}
.swatches{flex:1;height:11px;display:flex}
.swatches i{flex:1}
.analytics select,.analytics input[type=number],:deep(.forecasts select){margin:4px 0 8px}
.nearest button{width:100%;border:0;font-weight:500;font-size:13px;padding:4px 4px;text-align:left}
.nearest span{flex:1;text-overflow:ellipsis;overflow:hidden}
</style>

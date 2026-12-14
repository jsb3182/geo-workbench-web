<script setup lang="ts">
import {computed,onBeforeUnmount,ref,watch} from 'vue'
import {ChevronLeft,ChevronRight,Download,X,ScanSearch} from 'lucide-vue-next'
import {bandLabel,type BandStats} from './distanceBands'
import type {BandGrouping} from './bandGroups'
import {bandSelection,compareBands,groupColors,type BandSelection,type BandComparison,type GroupSave,type ParcelHighlight} from './bandSelection'
import BandMatches from './BandMatches.vue'

const props=defineProps<{stats:BandStats,report:BandGrouping,busy:boolean}>()
const emit=defineEmits<{highlight:[pick?:ParcelHighlight],compare:[result:BandComparison],saveGroups:[options:GroupSave],open:[row:number],save:[pick:BandSelection,format:'gpkg'|'xlsx']}>()
const chosen=ref(-1)
const page=ref(0),scope=ref(-1),size=10
const pick=computed(()=>bandSelection(props.stats,props.report,chosen.value,scope.value))
const multiple=ref(false)
const slots=ref<number[]>([])
const comparison=computed(()=>compareBands(props.stats,props.report,slots.value,scope.value))
const boundary=ref<'full'|'clip'>('full'),labels=ref(false)
watch([comparison,boundary],()=>labels.value=false)
function saveGroups(){
  const result=comparison.value
  if(!result?.count||props.busy)return
  emit('saveGroups',{pick:result,clip:boundary.value==='clip',labels:labels.value})
  labels.value=false
}
const full=computed(()=>slots.value.length===groupColors.length&&!slots.value.includes(-1))
function toggleMode(){
  slots.value=multiple.value&&chosen.value>=0?[chosen.value]:[]
  chosen.value=-1
}
function choose(index:number){
  if(!multiple.value){
    chosen.value=chosen.value===index?-1:index
    return
  }
  const current=slots.value.indexOf(index),empty=slots.value.indexOf(-1)
  if(current>=0)slots.value[current]=-1
  else if(empty>=0)slots.value[empty]=index
  else if(!full.value)slots.value.push(index)
}
watch(()=>comparison.value??pick.value,value=>{
  if(!value)chosen.value=-1
  emit('highlight',value)
})
onBeforeUnmount(()=>emit('highlight'))
const total=computed(()=>scope.value<0?{count:props.stats.rows.length,overlap:props.stats.overlap}:props.stats.bands[scope.value])
const pages=computed(()=>Math.ceil(props.report.groups.length/size))
const visible=computed(()=>props.report.groups.slice(page.value*size,(page.value+1)*size)
  .map((g,i)=>({index:page.value*size+i,slot:slots.value.indexOf(page.value*size+i),value:g.value,kind:g.kind,metric:scope.value<0?g:g.bands[scope.value]})))
const area=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:3})
const format=(n:number)=>n>0&&n<.001?'<0.001':area.format(n)
watch(()=>props.report,()=>{slots.value=[];chosen.value=-1;scope.value=-1;page.value=0},{flush:'sync'})
watch(page,()=>chosen.value=-1)
</script>

<template>
  <label>비교 범위
    <select v-model.number="scope" aria-label="속성 통계의 거리 구간">
      <option :value="-1">전체 구간</option>
      <option v-for="(band,i) in stats.bands" :key="band.to" :value="i">{{bandLabel(band)}}</option>
    </select>
  </label>
  <label class="mode"><input type="checkbox" v-model="multiple" @change="toggleMode">여러 그룹 비교</label>
  <p v-if="multiple" role="status">{{full?'8개를 선택했습니다. 다른 그룹을 추가하려면 하나를 제외하세요.':'다른 페이지의 속성값도 함께 고를 수 있습니다. 최대 8개까지 비교합니다.'}}</p>
  <table aria-label="필지 속성별 통계">
    <caption>{{report.field||'(이름 없는 열)'}} · {{report.groups.length.toLocaleString()}}개 그룹</caption>
    <thead><tr><th>속성값</th><th>필지 수</th><th>교차 면적(㎡)</th></tr></thead>
    <tbody>
      <tr v-for="{value,kind,metric,index,slot} in visible" :key="index" :class="{active:multiple?slot>=0:chosen===index&&metric.count}">
        <th scope="row">
          <button :aria-label="value+' '+kind+(multiple?' 비교':' 필지 찾기')" :disabled="multiple?full&&slot<0:!metric.count"
            :aria-pressed="multiple?slot>=0:chosen===index&&metric.count>0" @click="choose(index)">
            <span v-if="slot>=0" class="swatch" :style="{backgroundColor:groupColors[slot]}">{{slot+1}}</span>
            <bdi>{{value}}</bdi><small>{{kind}}</small>
          </button>
        </th>
        <td>{{metric.count.toLocaleString()}}</td>
        <td>{{format(metric.overlap)}}</td>
      </tr>
    </tbody>
    <tfoot><tr><th scope="row">전체 합계</th><td>{{total.count.toLocaleString()}}</td><td>{{format(total.overlap)}}</td></tr></tfoot>
  </table>
  <div v-if="pages>1" class="pages">
    <button aria-label="이전 속성 그룹" :disabled="!page" @click="page--"><ChevronLeft/></button>
    <span aria-live="polite">{{page+1}} / {{pages}}</span>
    <button aria-label="다음 속성 그룹" :disabled="page+1>=pages" @click="page++"><ChevronRight/></button>
  </div>
  <template v-if="comparison">
    <div class="pages">
      <strong aria-live="polite">선택 {{comparison.groups.length}}개 · {{comparison.count.toLocaleString()}}필지</strong>
      <button aria-label="비교 필지 확대" title="비교 필지 확대" :disabled="!comparison.count" @click="emit('highlight',comparison)"><ScanSearch/></button>
      <button aria-label="비교 선택 해제" title="비교 선택 해제" @click="slots=[]"><X/></button>
    </div>
    <table aria-label="선택 그룹 비교">
      <caption>{{scope<0?'전체 구간':bandLabel(stats.bands[scope])}} · 번호를 누르면 그룹이 제외됩니다.</caption>
      <thead><tr><th>선택 그룹</th><th>필지 수</th><th>교차 면적(㎡)</th></tr></thead>
      <tbody>
        <tr v-for="g in comparison.groups" :key="g.slot">
          <th scope="row">
            <button :aria-label="(g.slot+1)+'번 그룹 제외'" :title="g.value+' 제외'" @click="slots[g.slot]=-1">
              <span class="swatch" :style="{backgroundColor:groupColors[g.slot]}">{{g.slot+1}}</span>
              <bdi>{{g.value}}</bdi><small>{{g.kind}}</small>
            </button>
          </th>
          <td>{{g.count.toLocaleString()}}</td><td>{{format(g.overlap)}}</td>
        </tr>
      </tbody>
      <tfoot><tr><th scope="row">선택 합계</th><td>{{comparison.count.toLocaleString()}}</td><td>{{format(comparison.overlap)}}</td></tr></tfoot>
    </table>
    <p v-if="comparison.groups.length<2">속성값을 하나 더 고르면 비교 엑셀을 저장할 수 있습니다.</p>
    <p v-else-if="!comparison.count">이 범위에 해당하는 필지가 없습니다.</p>
    <button :disabled="busy||comparison.groups.length<2||!comparison.count" @click="emit('compare',comparison)"><Download/>선택 그룹 엑셀 저장</button>
    <div class="spatial">
      <label>저장 경계
        <select aria-label="선택 그룹 저장 경계" v-model="boundary">
          <option value="full">필지 전체</option>
          <option value="clip">구간과 교차한 부분</option>
        </select>
      </label>
      <p>{{boundary==='full'?'원본 필지 B의 좌표계를 유지합니다.':'지도는 필지 전체를 강조합니다. 파일에는 겹친 면만 EPSG:5186으로 담습니다.'}}</p>
      <label class="mode"><input type="checkbox" v-model="labels" :disabled="busy||!comparison.count">그룹 값과 자료형 포함</label>
      <p>{{labels?'이번 파일에 선택한 속성값이 들어갑니다. 공유 전에 확인하세요.':'그룹 번호와 원본 행, 거리와 면적, 비율만 경계와 함께 저장합니다.'}}</p>
      <button :disabled="busy||!comparison.count" @click="saveGroups"><Download/>선택 그룹 GeoPackage 저장</button>
    </div>
  </template>
  <BandMatches v-else-if="pick" :selection="pick" :busy="busy" @clear="chosen=-1" @fit="emit('highlight',pick)"
    @open="emit('open',$event)" @save="emit('save',pick,$event)"/>
  <p v-else-if="!multiple">속성값을 누르면 해당 필지를 지도에서 강조합니다.</p>
  <p>구간 비교 엑셀에는 모든 그룹과 거리 구간이 들어갑니다.</p>
</template>

<style scoped>
label,.pages{display:flex;justify-content:space-between;gap:8px;align-items:center;font-size:14px}
select{margin:0;width:0;flex:1;font-size:14px}
table{width:100%;table-layout:fixed;border-collapse:collapse;font-size:13px}
caption{text-align:left;color:var(--secondary);padding-bottom:8px;overflow-wrap:anywhere}
th,td{padding:8px 4px;text-align:right;border-bottom:1px solid var(--edge);overflow-wrap:anywhere}
th:first-child{width:39%;text-align:left}
th:nth-child(2){width:21%}
thead,tfoot{background:var(--surface)}
tfoot{font-weight:600}
td{font-family:var(--number)}
small{display:block;color:var(--secondary);font-size:12px;font-weight:400}
bdi{white-space:pre-wrap;text-decoration:underline;text-underline-offset:3px}
th button{display:block;white-space:normal;width:100%;text-align:left;font:inherit;overflow-wrap:anywhere;padding:0;border:0;color:var(--action);background:transparent}
.active{background:var(--selected)}
.spatial{display:grid;gap:8px;border-top:1px solid var(--edge);padding-top:12px;grid-template-columns:minmax(0,1fr)}
.spatial button{white-space:normal;padding-inline:4px;font-size:14px}
.mode{justify-content:flex-start;cursor:pointer}
.mode input{width:18px;height:18px;margin:0;accent-color:var(--action)}
.swatch{display:inline-block;min-width:20px;text-align:center;margin-right:4px;color:var(--paper);font:600 13px/20px var(--number)}
.pages strong{flex:1;font-size:14px}
p{color:var(--secondary);font-size:13px;line-height:1.5;margin:0}
</style>

<script setup lang="ts">
import {computed,onBeforeUnmount,onMounted,ref,shallowRef} from 'vue'
import {Eye,EyeOff,FileSpreadsheet,ScanSearch} from 'lucide-vue-next'
import {groupColors} from './bandSelection'
import type {SavedGroups} from './savedGroups'
import type {GroupCheck} from './groupCheck'
import {webBudget,webLimit} from './snap'

const props=defineProps<{name:string,saved:SavedGroups,book?:File,visible:boolean}>()
const hidden=defineModel<number[]>({required:true})
const emit=defineEmits<{zoom:[],consumed:[]}>()
const visibleGroups=computed(()=>props.saved.groups.filter(g=>!hidden.value.includes(g.no)))
const count=computed(()=>visibleGroups.value.reduce((n,g)=>n+g.count,0))
const overlap=computed(()=>visibleGroups.value.reduce((n,g)=>n+g.overlap,0))
const format=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:3})
const area=(n:number)=>n>0&&n<.001?'<0.001':format.format(n)
function toggle(no:number){
  hidden.value=hidden.value.includes(no)?hidden.value.filter(n=>n!==no):[...hidden.value,no]
}

const input=ref<HTMLInputElement>()
const result=shallowRef<GroupCheck>()
const message=ref(''),busy=ref(false)
let worker:Worker|undefined,timer:number|undefined
function stop(){
  worker?.terminate()
  worker=undefined
  window.clearTimeout(timer)
  busy.value=false
}
function compare(file?:File){
  if(!file)return
  if(input.value)input.value.value=''
  stop()
  result.value=undefined
  message.value=''
  if(!/\.xlsx$/i.test(file.name)||file.size>webLimit){
    message.value='20MB 이내의 그룹 비교 엑셀을 확인하세요.'
    return
  }
  const fail=()=>{
    stop()
    message.value='엑셀을 확인하세요. 수식이나 매크로가 없는 선택 그룹 엑셀이 필요합니다.'
  }
  try{
    busy.value=true
    const current=worker=new Worker(new URL('./groupCheck.worker.ts',import.meta.url),{type:'module'})
    current.onmessage=({data}:MessageEvent<GroupCheck|null>)=>{
      if(worker!==current)return
      if(!data){fail();return}
      stop()
      result.value=data
    }
    current.onerror=()=>{if(worker===current)fail()}
    timer=window.setTimeout(fail,webBudget.timeout)
    current.postMessage({file,saved:props.saved})
  }catch{fail()}
}
onMounted(()=>{if(props.book){compare(props.book);emit('consumed')}})
onBeforeUnmount(stop)
</script>

<template>
  <section class="restored" aria-label="저장 그룹 복원">
    <header>
      <h3>저장 그룹 · {{saved.groups.length}}개</h3>
      <button :disabled="!hidden.length" @click="hidden=[]">모든 그룹 표시</button>
      <button title="표시 그룹 확대" aria-label="표시 그룹 확대" :disabled="!count" @click="emit('zoom')"><ScanSearch/></button>
    </header>
    <p>{{name}}</p>
    <p>{{saved.from}}~{{saved.to}} m · 저장 면적 {{area(saved.area)}}㎡</p>
    <table aria-label="복원한 그룹별 교차 면적">
      <thead><tr><th>그룹</th><th>필지 수</th><th>교차 면적(㎡)</th></tr></thead>
      <tbody>
        <tr v-for="g in saved.groups" :key="g.no">
          <th scope="row">
            <button :aria-label="g.no+'번 그룹 표시'" :aria-pressed="!hidden.includes(g.no)" @click="toggle(g.no)">
              <EyeOff v-if="hidden.includes(g.no)"/><Eye v-else/>
              <span class="swatch" :style="{backgroundColor:groupColors[g.no-1]}">{{g.no}}</span>
            </button>
            <template v-if="g.label!==undefined"><bdi>{{g.label}}</bdi><small>{{g.kind}}</small></template>
          </th>
          <td>{{g.count.toLocaleString()}}</td><td>{{area(g.overlap)}}</td>
        </tr>
      </tbody>
      <tfoot><tr><th>전체 합계</th><td>{{saved.count.toLocaleString()}}</td><td>{{area(saved.overlap)}}</td></tr></tfoot>
    </table>
    <strong role="status">{{visible?'표시 '+count.toLocaleString()+'필지 · '+area(overlap)+'㎡':'레이어가 숨겨져 있습니다.'}}</strong>
    <p>숨긴 그룹도 전체 합계와 엑셀 대조에 포함됩니다.</p>
    <input ref="input" type="file" accept=".xlsx" hidden aria-label="그룹 비교 엑셀 파일" @change="compare(input?.files?.[0])">
    <button @click="input?.click()"><FileSpreadsheet/>엑셀로 대조</button>
    <p v-if="busy" role="status">원본 행과 면적을 대조하고 있습니다.</p>
    <p v-else-if="message" role="alert">{{message}}</p>
    <template v-else-if="result">
      <p>그룹 번호와 원본 행, 면적과 비율을 대조했습니다.</p>
      <strong role="status">{{result.count?'불일치 '+result.count.toLocaleString()+'건':saved.count.toLocaleString()+'필지 일치'}}</strong>
      <ul v-if="result.count"><li v-for="(issue,i) in result.issues.slice(0,10)" :key="i">{{issue.row?'원본 '+issue.row+'행 · ':''}}{{issue.kind}}</li></ul>
      <p v-if="result.count>10">처음 10건만 표시합니다.</p>
    </template>
  </section>
</template>

<style scoped>
.restored{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;border-block:1px solid var(--edge);padding:12px 0;margin:12px 0;font-size:14px}
header{display:flex;align-items:center;gap:4px}
h3{margin:0;flex:1;font-size:14px}
header button{font-size:13px;padding:4px}
p,small{color:var(--secondary);font-size:13px;overflow-wrap:anywhere;margin:0;line-height:1.5}
table{border-collapse:collapse;table-layout:fixed;font-size:13px}
th,td{padding:4px;text-align:right;border-bottom:1px solid var(--edge);overflow-wrap:anywhere}
th:first-child{text-align:left;width:38%}
th:nth-child(2){width:21%}
thead,tfoot{background:var(--surface);font-weight:600}
td{font-family:var(--number)}
th button{padding:4px;gap:8px}
th button[aria-pressed=false]{color:var(--secondary);background:var(--surface)}
.swatch{display:inline-block;min-width:20px;text-align:center;color:var(--paper);font:600 13px/20px var(--number)}
bdi,small{display:block;white-space:pre-wrap}
ul{margin:0;padding-left:20px;font-size:13px;line-height:1.6}
</style>

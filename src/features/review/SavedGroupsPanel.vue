<script setup lang="ts">
import {computed,onMounted,provide,ref,watch} from 'vue'
import {Eye,EyeOff,FileSpreadsheet,ScanSearch} from 'lucide-vue-next'
import {groupColors} from '../analysis/bandSelection'
import type {Layer} from '../snap/snap'
import type {SavedGroups} from './savedGroups'
import {useGroupReview,type GroupSession,type GroupReport,type ParcelSelection} from './useGroupReview'
import {connectedFace,historyMapKey} from './historyMap'
import RevisionHistory from './RevisionHistory.vue'
import GroupIssues from './GroupIssues.vue'

const props=defineProps<{layer:Layer,saved:SavedGroups,book?:File,visible:boolean,highlighted:boolean}>()
const hidden=defineModel<number[]>({required:true})
const emit=defineEmits<{working:[busy:boolean],zoom:[],highlight:[faces:number[]],consumed:[],jump:[face?:number],download:[bytes:Uint8Array,report:GroupReport]}>()
function clearHighlight(){
  if(props.highlighted)emit('highlight',[])
}
provide(historyMapKey,{
  resolve:track=>connectedFace(props.layer.rows,props.saved.records,track),
  active:()=>props.highlighted,
  busy:()=>busy.value,
  save:(change,mapped)=>saveChanges(change,mapped?props.layer:undefined),
  highlight:faces=>emit('highlight',faces)
})
watch([hidden,()=>props.visible,()=>props.layer],clearHighlight)
const visibleGroups=computed(()=>props.saved.groups.filter(g=>!hidden.value.includes(g.no)))
const count=computed(()=>visibleGroups.value.reduce((n,g)=>n+g.count,0))
const overlap=computed(()=>visibleGroups.value.reduce((n,g)=>n+g.overlap,0))
const format=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:3})
const area=(n:number)=>n>0&&n<.001?'<0.001':format.format(n)
function toggle(no:number){
  hidden.value=hidden.value.includes(no)?hidden.value.filter(n=>n!==no):[...hidden.value,no]
}

const input=ref<HTMLInputElement>(),edited=ref<HTMLInputElement>()
const session=defineModel<GroupSession>('review')
const result=computed(()=>session.value?.result)
const {compare,restore,busy,message,saveHistory,saveChanges,save,saveSelected}=useGroupReview(session,(bytes,report)=>emit('download',bytes,report))
watch(busy,value=>emit('working',value),{flush:'sync'})
function select(parcels:ParcelSelection){
  if(session.value)session.value.parcels=parcels
}
function pick(control?:HTMLInputElement){
  const file=control?.files?.[0]
  if(!file)return
  control.value=''
  emit('jump')
  compare(file,props.saved,control===edited.value)
}
onMounted(()=>{if(props.book){compare(props.book,props.saved,false);emit('consumed')}})
</script>

<template>
  <section class="restored" aria-label="저장 그룹 복원">
    <header>
      <h3>저장 그룹 · {{saved.groups.length}}개</h3>
      <button :disabled="!hidden.length" @click="hidden=[]">모든 그룹 표시</button>
      <button title="표시 그룹 확대" aria-label="표시 그룹 확대" :disabled="!count" @click="emit('zoom')"><ScanSearch/></button>
    </header>
    <p>{{layer.name}}</p>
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
    <input ref="input" type="file" accept=".xlsx" hidden aria-label="그룹 비교 엑셀 파일" @change="pick(input)">
    <input ref="edited" type="file" accept=".xlsx" hidden aria-label="수정본 엑셀 파일" @change="pick(edited)">
    <div class="books">
      <button @click="input?.click()"><FileSpreadsheet/>엑셀로 대조</button>
      <button v-if="session" @click="edited?.click()">수정본 비교</button>
    </div>
    <p v-if="session">전후 비교는 처음 연 엑셀이 기준입니다. ‘엑셀로 대조’로 기준을 바꾸면 이력이 지워집니다.</p>
    <p v-if="busy&&!result" role="status">원본 행과 면적을 대조하고 있습니다.</p>
    <p v-if="message" role="alert">{{message}}</p>
    <button v-if="session&&session.base!==result" @click="emit('jump');restore()">기준 결과 보기</button>
    <p v-if="session?.notice" role="status">{{session.notice}}</p>
    <RevisionHistory v-if="session?.history" :steps="session.history.steps" :busy="busy"
      :parcels="session.parcels" @select="select"
      @collapse="clearHighlight" @save="saveHistory" @clear="emit('jump');restore(true)" @jump="face=>emit('jump',face)"/>
    <template v-if="result">
      <strong v-if="'issues' in result" role="status">{{result.count?'불일치 '+result.count.toLocaleString()+'건':saved.count.toLocaleString()+'필지 일치'}}</strong>
      <GroupIssues v-if="'changes' in result||result.count" :result="result" :saving="busy" :review="session?.review" @save-selected="saveSelected($event,layer)"
        @jump="face=>emit('jump',face)" @save="save(result)"/>
    </template>
  </section>
</template>

<style scoped src="../../design/components/review/SavedGroupsPanel.css"></style>

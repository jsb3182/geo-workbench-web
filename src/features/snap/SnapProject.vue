<script setup lang="ts">
import {computed,onBeforeUnmount,ref,shallowRef,watch,markRaw} from 'vue'
import {FolderOpen,Save} from 'lucide-vue-next'
import type {Feature} from 'geojson'
import {groupColors} from '../analysis/bandSelection'
import {restoreReview,saveReview} from '../review/projectReview'
import type {SavedGroups} from '../review/savedGroups'
import {webBudget,webLimit} from './snap'
import type {Sheet} from './snapLayers'
import {downloadFile} from './downloadFile'
import {checkProject,packProject,invalid,type Project,type ProjectWork as Work} from './snapProject'

type Reply={project:Project,maps:{rows:Feature[],stats?:SavedGroups}[],error?:string}
const props=defineProps<Work&{busy:boolean}>()
const emit=defineEmits<{restore:[work:Work],working:[value:boolean]}>()
const file=shallowRef<File>(),picker=ref<HTMLInputElement>()
const error=ref(''),notice=ref(''),working=ref(false)
const problem=computed(()=>{
  if(props.layers.some(l=>l.projectEdits))return '보정한 경계가 있습니다. 검사 결과에서 보정본을 저장해 다시 여세요.'
  const ids=props.layers.map(l=>l.projectId)
  if(ids.some(id=>!id))return '원본을 식별할 수 없습니다. HTTPS에서 파일을 다시 여세요.'
  if(new Set(ids).size!==ids.length)return '중복 원본을 제거한 뒤 프로젝트를 사용하세요.'
  return ''
})
const disabled=computed(()=>props.busy||working.value||!!problem.value)
let worker:Worker|undefined,timer:number|undefined
function finish(){
  worker?.terminate()
  worker=undefined
  window.clearTimeout(timer)
  working.value=false
  emit('working',false)
}
function clear(){error.value='';notice.value=''}
function start(){
  clear()
  working.value=true
  emit('working',true)
}
function failed(reason:string){
  error.value=reason
  finish()
}
function pick(){
  clear()
  file.value=picker.value?.files?.[0]
  if(picker.value)picker.value.value=''
}
onBeforeUnmount(finish)
watch(()=>props.layers,(_next,prior)=>{
  if(prior.length!==props.layers.length){clear();file.value=undefined}
})
async function save(){
  if(disabled.value)return
  start()
  try{
    if(props.stack.some(s=>!s.rows.length))return failed('저장할 레이어의 좌표계를 먼저 확인하세요.')
    if(!(props.cm>0&&props.cm<=50))return failed('검수 프로젝트를 저장하려면 허용오차를 확인하세요.')
    const {layers,scope,sync,anchor,cm}=props
    const sheets=props.stack.map(({index,shown,transparency,color,saved})=>{
      const layer=layers[index]
      return {id:layer.projectId!,index,count:layer.faces.length,crs:layer.crs,shown,transparency,color,
        selected:[...(props.selections[index]??[])],hidden:saved?[...saved.hidden]:null,
        review:saved?.review?saveReview(saved.review):null}
    })
    const bytes=await packProject(checkProject({version:1,scope,sync,anchor,cm,sheets},layers))
    if(!working.value)return
    downloadFile(bytes,'스냅-검수.gwp.json')
    notice.value=layers.length+'개 레이어의 검수 프로젝트를 저장했습니다.'
    finish()
  }catch{failed('검수 프로젝트를 저장하지 못했습니다. 비교 이력과 파일 크기(최대 20MB)를 확인하세요.')}
}
function receive({data}:MessageEvent<Reply>){
  if(data.error)return failed(data.error)
  try{
    const {scope,anchor,sync,cm,sheets}=data.project
    const layers:Work['layers']=[],selections:Work['selections']={}
    const stack=sheets.map((s,pos)=>{
      const {index,shown,color,transparency,crs}=s
      const {rows,stats}=data.maps[pos]
      layers[index]={...props.layers.find(l=>l.projectId===s.id)!,crs}
      selections[index]=s.selected
      const entry:Sheet={index,shown,color,transparency,rows:markRaw(rows)}
      if(stats){
        const review=s.review===null?undefined:restoreReview(s.review,stats)
        entry.saved={stats:markRaw(stats),hidden:s.hidden!,review}
        entry.palette=markRaw(stats.records.map(r=>groupColors[r.no-1]))
      }
      return entry
    })
    emit('restore',{layers,stack,selections,scope,anchor,sync,cm})
    file.value=undefined
    notice.value=layers.length+'개 레이어의 검수 프로젝트를 복원했습니다.'
    finish()
  }catch{failed(invalid)}
}
function restore(){
  if(disabled.value||!file.value)return
  start()
  if(file.value.size>webLimit)return failed('프로젝트 파일은 20MB까지 열 수 있습니다.')
  try{
    worker=new Worker(new URL('./snap.worker.ts',import.meta.url),{type:'module'})
    worker.onmessage=receive
    worker.onerror=()=>failed(invalid)
    timer=window.setTimeout(()=>failed('프로젝트 복원이 60초를 넘겨 중단했습니다.'),webBudget.timeout)
    worker.postMessage({action:'project',file:file.value,layers:props.layers})
  }catch{failed(invalid)}
}
</script>

<template>
  <section class="snap-project" aria-label="검수 프로젝트">
    <h2>검수 프로젝트</h2>
    <p class="help">레이어 설정과 필지 선택, 엑셀 대조 이력을 저장합니다. 원본과 분석 결과, 보정 기록은 따로 보관하세요.</p>
    <div class="project-buttons">
      <button :disabled="disabled" @click="save"><Save/>프로젝트 저장</button>
      <button :disabled="disabled" @click="picker?.click()"><FolderOpen/>프로젝트 열기</button>
    </div>
    <input hidden ref="picker" type="file" accept=".json" aria-label="프로젝트 파일" @change="pick">
    <p v-if="problem" class="help">{{problem}}</p>
    <template v-else-if="file">
      <p class="help">{{file.name}} · 복원하면 현재 설정과 대조 이력을 교체하고 분석 결과와 보정 기록을 지웁니다.</p>
      <button class="project-restore" :disabled="disabled" @click="restore">프로젝트 복원</button>
    </template>
    <p v-if="error" role="alert">{{error}}</p>
    <p v-else-if="working||notice" role="status">{{working?'프로젝트 처리 중':notice}}</p>
  </section>
</template>

<style scoped src="../../design/components/snap/SnapProject.css"></style>

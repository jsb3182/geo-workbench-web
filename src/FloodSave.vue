<script setup lang="ts">
import {ref} from 'vue'
import {Download} from 'lucide-vue-next'
import type {District,Result} from './floodModel'

const props=defineProps<{district:District,result?:Result,index:number}>()
const emit=defineEmits<{stop:[]}>()
const box=ref<HTMLElement>(),button=ref<HTMLButtonElement>()
const opened=ref(false),saving=ref(false),failed=ref(false)
function close(){opened.value=false;button.value?.focus()}
function toggle(){
  emit('stop');failed.value=false;opened.value=!opened.value
}
function blur(e:FocusEvent){
  if(!box.value?.contains(e.relatedTarget as Node|null))opened.value=false
}
async function save(kind:'grid'|'timeline'|'timing'){
  const grid=kind==='grid'
  const {district,result,index}=props
  if(!result||saving.value||(grid&&district.source!=='practice'))return
  saving.value=true;failed.value=false
  try{
    const time=new Date().toISOString()
    const {floodCSV,floodPackage,timingCSV}=await import('./floodExport')
    let file:Blob
    if(grid){
      const [{default:init},{default:wasm}]=await Promise.all([import('sql.js'),import('sql.js/dist/sql-wasm.wasm?url')])
      const sql=await init({locateFile:()=>wasm})
      if(!box.value||props.result!==result)return
      const bytes=floodPackage(sql,district,result,index,time)
      file=new Blob([new Uint8Array(bytes)],{type:'application/geopackage+sqlite3'})
    }else file=new Blob(['\uFEFF',(kind==='timing'?timingCSV:floodCSV)(result,district.source,time)],{type:'text/csv;charset=utf-8'})
    if(!box.value||props.result!==result)return
    const link=document.createElement('a')
    link.download=grid?'flood-practice-'+index*2+'min.gpkg':'flood-'+district.source+'-'+kind+'.csv'
    link.href=URL.createObjectURL(file)
    link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000)
    close()
  }catch{failed.value=true}
  finally{saving.value=false}
}
</script>

<template>
  <div ref="box" class="save" @focusout="blur" @keydown.esc.stop.prevent="close">
    <button ref="button" :disabled="!result" :aria-expanded="!!result&&opened" @click="toggle"><Download/>결과 저장</button>
    <div v-if="opened&&result" class="menu" role="group" aria-label="침수 결과 내보내기">
      <strong>{{saving?'파일 만드는 중…':'가상 강우 실험 결과'}}</strong>
      <button :disabled="saving" @click="save('timeline')">전체 시간 CSV</button>
      <button :disabled="saving" @click="save('timing')">시간 구간 CSV</button>
      <template v-if="district.source==='practice'">
        <button :disabled="saving" @click="save('grid')">현재 격자 GeoPackage</button>
        <p>{{index*2}}분의 격자에 실험 전체의 침수 시간과 횟수를 담습니다. 시간표도 함께 저장합니다.</p>
      </template>
      <p v-else>브이월드 기반 실험은 위치와 원본 지형·건물을 제외한 시간별 집계만 저장합니다.</p>
      <p v-if="failed" role="alert">파일을 저장하지 못했습니다. 다시 시도하세요.</p>
    </div>
  </div>
</template>
<style scoped>
.save{position:relative}
.save button{min-height:36px;padding:8px 12px;gap:4px;font-size:14px}
.menu{position:absolute;z-index:3;top:calc(100% + 8px);right:0;width:236px;max-height:70vh;overflow:auto;background:var(--paper);padding:12px;border:1px solid var(--edge);border-radius:8px;box-shadow:0 4px 16px var(--scene-shadow)}
.menu button{margin-top:8px;width:100%}
.menu p{margin:8px 0 0;line-height:1.55;color:var(--secondary);font-size:13px}
@media(max-width:600px){.save button{padding:4px;font-size:12px}.menu{right:-40px}.save>button svg{display:none}}
</style>

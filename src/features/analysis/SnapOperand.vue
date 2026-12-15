<script setup lang="ts">
import {computed} from 'vue'
import {Table2} from 'lucide-vue-next'
import type {Layer} from '../snap/snap'
import type {Sheet} from '../snap/snapLayers'

const props=defineProps<{layers:Layer[],stack:Sheet[],selections:Record<number,number[]>,exclude?:number}>()
const c=defineModel<{name:string,index:number,scope:string}>({required:true})
const emit=defineEmits<{table:[sheet:Sheet]}>()
const sheet=computed(()=>props.stack.find(s=>s.index===c.value.index))
const options=computed(()=>props.layers.map((_,i)=>i).filter(i=>i!==props.exclude))
</script>

<template>
  <div class="operand">
    <label><b :style="{color:sheet?.color}">{{c.name}}</b>
      <select :aria-label="c.name+' 입력 레이어'" v-model.number="c.index">
        <option v-for="i in options" :key="i" :value="i">{{layers[i].name}}</option>
      </select>
    </label>
    <button :aria-label="c.name+' 속성표 열기'" title="속성표에서 선택" @click="sheet&&emit('table',sheet)"><Table2/></button>
    <div class="scope">
      <small>{{layers[c.index]?.crs==='wkt'?'파일 좌표계':layers[c.index]?.crs?'EPSG:'+layers[c.index].crs:'좌표계 미정'}}</small>
      <select v-model="c.scope" :aria-label="c.name+' 범위'">
        <option value="all">전체 면 ({{layers[c.index]?.faces.length}})</option>
        <option value="selected">선택한 면 ({{selections[c.index]?.length??0}})</option>
      </select>
    </div>
  </div>
</template>

<style scoped src="../../design/components/analysis/SnapOperand.css"></style>

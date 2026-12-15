<script setup lang="ts">
import {computed,ref} from 'vue'
import BandGroups from './BandGroups.vue'
import type {BandSelection,BandComparison,GroupSave,ParcelHighlight} from './bandSelection'
import {groupBands,type BandGrouping} from './bandGroups'
import {tableKeys,type SourceRow} from '../snap/snap'
import {Download} from 'lucide-vue-next'
import {bandColors,bandLabel,type BandStats} from './distanceBands'

const props=defineProps<{stats:BandStats,source:SourceRow[],active?:number,busy:boolean}>()
defineEmits<{zoom:[index:number],save:[grouping?:BandGrouping],highlight:[pick?:ParcelHighlight],compare:[result:BandComparison],saveGroups:[options:GroupSave],
  open:[row:number],saveMatch:[pick:BandSelection,format:'gpkg'|'xlsx']}>()
const field=ref(-1)
const keys=computed(()=>tableKeys(props.source))
const result=computed<{report?:BandGrouping,error?:string}>(()=>{
  if(field.value<0)return {}
  try{return {report:groupBands(props.stats,props.source,keys.value[field.value])}}
  catch(e){return {error:e instanceof Error?e.message:'집계할 열을 확인하세요.'}}
})
const area=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:3})
const format=(n:number)=>n>0&&n<.001?'<0.001':area.format(n)
</script>

<template>
  <div class="summary" role="status">
    <strong>고유 필지 {{stats.rows.length.toLocaleString()}}건</strong>
    <span>여러 구간 {{stats.multiple.toLocaleString()}}건</span>
    <strong>교차 면적 합계 {{format(stats.overlap)}} m²</strong>
  </div>
  <table aria-label="거리 구간별 통계">
    <thead><tr><th>구간(m)</th><th>필지 수</th><th>교차 면적(㎡)</th></tr></thead>
    <tbody>
      <tr v-for="(b,i) in stats.bands" :key="b.to" :class="{active:i===active}">
        <th scope="row">
          <button :aria-pressed="active===i" :aria-label="bandLabel(b)+' 구간 확대'" @click="$emit('zoom',i)">
            <i :style="{backgroundColor:bandColors[i]}"/>{{b.from}}~{{b.to}}
          </button>
        </th>
        <td>{{b.count.toLocaleString()}}</td>
        <td>{{format(b.overlap)}}
          <span v-if="stats.overlap" aria-hidden="true" :style="{backgroundColor:bandColors[i],width:100*b.overlap/stats.overlap+'%'}"/>
        </td>
      </tr>
    </tbody>
  </table>
  <p v-if="stats.rows.length">거리를 눌러 구간을 확대하세요. 고유 필지 수는 중복을 뺀 값입니다.</p>
  <p v-else>바깥 띠와 면적으로 겹친 필지가 없습니다. 거리나 대상 범위를 바꿔 보세요.</p>
  <template v-if="stats.rows.length&&keys.length">
    <label>속성별 집계
      <select v-model.number="field" aria-label="속성별 집계 기준 열">
        <option :value="-1">선택 안 함</option>
        <option v-for="(key,i) in keys.slice(0,256)" :key="i" :value="i">{{key||'(이름 없는 열)'}}</option>
      </select>
    </label>
    <p v-if="keys.length>256">대상 속성표의 처음 256개 열을 표시합니다.</p>
    <p v-if="result.error" role="alert">{{result.error}}</p>
    <BandGroups v-if="result.report" :report="result.report" :stats="stats" :busy="busy"
      @save-groups="$emit('saveGroups',$event)" @compare="$emit('compare',$event)" @highlight="$emit('highlight',$event)" @open="$emit('open',$event)" @save="(pick,format)=>$emit('saveMatch',pick,format)"/>
  </template>
  <button :disabled="busy||!stats.rows.length||!!result.error" @click="$emit('save',result.report)"><Download/>구간 비교 엑셀 저장</button>
</template>

<style scoped src="../../design/components/analysis/BandTable.css"></style>

<script setup lang="ts">
import {RotateCcw} from 'lucide-vue-next'

const area=defineModel<string>('area',{required:true})
const ratio=defineModel<string>('ratio',{required:true})
const any=defineModel<boolean>('any',{required:true})
defineProps<{error?:string}>()
function reset(){
  area.value=''
  ratio.value=''
  any.value=false
}
</script>

<template>
  <section aria-label="필지 선별 조건">
    <div class="toolbar">
      <strong>필지 선별</strong>
      <button :disabled="!area&&!ratio&&!any" @click="reset"><RotateCcw/>조건 초기화</button>
    </div>
    <div class="fields">
      <label>최소 교차 면적(㎡)
        <input v-model="area" inputmode="decimal" maxlength="24" placeholder="제한 없음" aria-describedby="impact-help">
      </label>
      <label>최소 교차 비율(%)
        <input v-model="ratio" inputmode="decimal" maxlength="24" placeholder="제한 없음" aria-describedby="impact-help">
      </label>
    </div>
    <div class="fields" role="group" aria-label="두 조건 적용 방식">
      <button :aria-pressed="!any" :disabled="!area||!ratio" @click="any=false">모두 충족</button>
      <button :aria-pressed="any" :disabled="!area||!ratio" @click="any=true">하나 이상</button>
    </div>
    <p id="impact-help">입력한 기준 이상인 필지를 반올림 전에 선별합니다. 빈칸은 조건에서 제외합니다.</p>
    <p v-if="error" role="alert">{{error}}</p>
  </section>
</template>

<style scoped src="../../design/components/analysis/ImpactFilter.css"></style>
